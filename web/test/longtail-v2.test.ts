/**
 * Long Tail v2 (2026-12-07): naira-first wish conversion, the token safety rules, token math, receipt pricing,
 * the on-chain client (proxy -> GeckoTerminal fallback) and the attribution audit for on-chain data.
 */
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { OnchainClient } from "../src/lib/onchain";
import {
  checkTokenSafety,
  COINGECKO_API_URL,
  formatTokenAmount,
  GECKOTERMINAL_ATTRIBUTION_URL,
  isAllowedOnchainPath,
  liquidityFromPools,
  MINTS,
  parseTokenInfo,
  parseTokenPools,
  parseTokensMulti,
  planTokenTransfer,
  priceFromOhlcv,
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
  tokenInfoPath,
  tokensMultiPath,
  tokenUnitsToUsdCents,
  transferCheckedData,
  usdCentsToTokenUnits,
  type TokenSecurity,
} from "../src/shared/onchain";
import { buildReceipt, fxPerUsdAt, marketChartRangePath, nearestPrice } from "../src/shared/receipt";
import { applyGiftToWish, convertFiat, draftGoal, goalOf, wishProgress } from "../src/shared/wishGoal";

// SOL priced in each currency (CoinGecko /simple/price shape): $1 = ₦1,500 = R18.
const snap = { rates: { usd: 100, ngn: 150_000, zar: 1_800 } };

/* ------------------------------------------------------------ naira-first */

test("draftGoal: a ₦120,000 ask is saved in NGN with today's rate and its USD value", () => {
  assert.deepEqual(draftGoal(120_000, "ngn", snap), { ok: true, goalCurrency: "ngn", goalAmount: 120_000, goalFxPerUsd: 1500, neededCents: 8000 });
  assert.deepEqual(draftGoal(1000, "ngn", snap), { ok: false, reason: "too-small" }, "under $1");
  assert.deepEqual(draftGoal(16_000_000, "ngn", snap), { ok: false, reason: "too-large" }, "over $10,000");
  assert.deepEqual(draftGoal(5000, "ngn", null), { ok: false, reason: "no-rate" });
  assert.equal((draftGoal(50, "usd", { rates: { usd: 1 } }) as { goalFxPerUsd: number }).goalFxPerUsd, 1);
});

test("wishProgress: measured in NGN, shown in the viewer's currency at the live rate", () => {
  const wish = { neededCents: 8000, raisedCents: 5760, goalCurrency: "ngn", goalAmount: 120_000, goalFxPerUsd: 1500, raisedGoal: 86_400 };
  const ng = wishProgress(wish, snap, "ngn");
  assert.equal(ng.fraction, 0.72);
  assert.deepEqual(ng.viewer, { code: "ngn", goal: 120_000, raised: 86_400, remaining: 33_600 }, "same currency: exact, no drift");
  assert.equal(ng.remainingUsdCents, 2240);
  const za = wishProgress(wish, snap, "zar");
  assert.equal(Math.round(za.viewer!.goal), 1440);
  assert.equal(Math.round(za.viewer!.raised), 1037);
  // Naira weakens to ₦1,600/$: the ask stays ₦120,000, but it's now fewer dollars.
  const weaker = wishProgress(wish, { rates: { usd: 100, ngn: 160_000 } }, "usd");
  assert.equal(weaker.viewer!.goal, 75);
  assert.equal(weaker.remainingUsdCents, 2100);
  assert.equal(wishProgress(wish, null, "zar").viewer, null, "no prices: nothing shown, nothing invented");
});

test("old USD wishes keep working (backward compatible)", () => {
  const old = { neededCents: 8500, raisedCents: 5200 };
  const g = goalOf(old);
  assert.deepEqual(g, { code: "usd", amount: 85, raised: 52, fxAtPost: 1, legacy: true });
  const p = wishProgress(old, snap, "ngn");
  assert.equal(p.remainingUsdCents, 3300);
  assert.equal(p.viewer!.goal, 127_500);
  assert.deepEqual(goalOf({ neededCents: 100, goalCurrency: "xyz", goalAmount: 5 }).legacy, true, "unknown currency -> USD");
  const t = applyGiftToWish(old, 3300, 1500);
  assert.deepEqual([t.raisedCents, t.raisedGoal, t.funded], [8500, null, true]);
});

test("applyGiftToWish: NGN raised uses the gift's block-time rate; funded only when the naira ask is met", () => {
  const wish = { neededCents: 8000, raisedCents: 0, goalCurrency: "ngn", goalAmount: 120_000, goalFxPerUsd: 1500, raisedGoal: 0 };
  const a = applyGiftToWish(wish, 5000, 1600); // $50 when $1 = ₦1,600
  assert.deepEqual([a.goalValue, a.raisedGoal, a.funded], [80_000, 80_000, false]);
  const b = applyGiftToWish({ ...wish, raisedGoal: 80_000, raisedCents: 5000 }, 2500, 1600);
  assert.equal(b.raisedGoal, 120_000);
  assert.equal(b.funded, true, "funded at ₦120,000 even though only $75 of the $80 USD-at-posting came in");
  const c = applyGiftToWish(wish, 1000, null);
  assert.equal(c.fxUsed, 1500, "unknown block-time FX falls back to the rate at posting");
  assert.equal(convertFiat(100, "usd", "ngn", snap), 150_000);
});

/* ---------------------------------------------------------- safety rules */

const clean: TokenSecurity = { mintAuthority: "no", freezeAuthority: "no", isHoneypot: false, holdersCount: 1000, top10Pct: 20, gtScore: 80, coingeckoId: null };
const base = { mint: MINTS.BONK, symbol: "BONK", priceUsd: 0.00002, liquidityUsd: 5_000_000, security: clean, tokenProgram: TOKEN_PROGRAM };

test("safety: a liquid, priced token with no freeze authority passes", () => {
  const r = checkTokenSafety(base);
  assert.equal(r.ok, true);
  assert.deepEqual(r.blocks, []);
});

test("safety: no CoinGecko price -> 'This token can't be safely valued'", () => {
  const r = checkTokenSafety({ ...base, priceUsd: null });
  assert.equal(r.ok, false);
  assert.equal(r.blocks[0].code, "no-price");
  assert.match(r.blocks[0].text, /^This token can't be safely valued\./);
});

test("safety: liquidity under $10,000 is blocked (exactly $10,000 passes)", () => {
  assert.equal(checkTokenSafety({ ...base, liquidityUsd: 9_999 }).blocks[0].code, "low-liquidity");
  assert.match(checkTokenSafety({ ...base, liquidityUsd: 9_999 }).blocks[0].text, /\$9,999 .*\$10,000/);
  assert.equal(checkTokenSafety({ ...base, liquidityUsd: null }).ok, false, "unknown liquidity is not assumed safe");
  assert.equal(checkTokenSafety({ ...base, liquidityUsd: 10_000 }).ok, true);
});

test("safety: active freeze authority blocks, except regulated USDC/USDT (shown as a note)", () => {
  const frozen = { ...clean, freezeAuthority: "yes" as const };
  const r = checkTokenSafety({ ...base, security: frozen });
  assert.equal(r.blocks[0].code, "freeze-authority");
  const usdc = checkTokenSafety({ ...base, mint: MINTS.USDC, symbol: "USDC", priceUsd: 1, security: { ...frozen, mintAuthority: "yes" } });
  assert.equal(usdc.ok, true);
  assert.match(usdc.notes.join(" "), /USDC \(Circle\) can be frozen by its issuer/);
  assert.ok(!usdc.notes.some((n) => /can still be created/.test(n)), "issuer-minted stablecoin isn't warned about minting");
});

test("safety: honeypot and Token-2022 block; mint authority and holder concentration are plain notes", () => {
  assert.equal(checkTokenSafety({ ...base, security: { ...clean, isHoneypot: true } }).blocks[0].code, "honeypot");
  assert.equal(checkTokenSafety({ ...base, tokenProgram: TOKEN_2022_PROGRAM }).blocks[0].code, "token-2022");
  const r = checkTokenSafety({ ...base, security: { ...clean, mintAuthority: "yes", top10Pct: 72.4 } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.notes, ["More BONK can still be created, so its price can drop.", "The 10 largest holders own 72% of BONK. Big sales by a few wallets can move its price."]);
  const multi = checkTokenSafety({ ...base, priceUsd: null, liquidityUsd: 50, security: { ...clean, freezeAuthority: "yes" } });
  assert.deepEqual(multi.blocks.map((b) => b.code), ["no-price", "low-liquidity", "freeze-authority"], "every reason is listed");
});

test("CoinGecko on-chain parsing: tokens/multi, info (authorities, holders), pools, OHLCV", () => {
  const multi = parseTokensMulti({ data: [{ attributes: { address: MINTS.JUP, symbol: "JUP", name: "Jupiter", decimals: 6, price_usd: "0.81", total_reserve_in_usd: "12345678.9", coingecko_coin_id: "jupiter-exchange-solana", image_url: "https://x/y.png" } }, { attributes: { address: "bad", decimals: 6 } }] });
  assert.deepEqual(multi, [{ mint: MINTS.JUP, symbol: "JUP", name: "Jupiter", decimals: 6, priceUsd: 0.81, reserveUsd: 12345678.9, coingeckoId: "jupiter-exchange-solana", imageUrl: "https://x/y.png" }]);
  assert.equal(parseTokensMulti({ data: [{ attributes: { address: MINTS.JUP, decimals: 6, price_usd: null } }] })[0].priceUsd, null);
  const info = parseTokenInfo({ data: { attributes: { mint_authority: "no", freeze_authority: "yes", is_honeypot: "unknown", holders: { count: 19901, distribution_percentage: { top_10: "32.9547" } }, gt_score: 72.7 } } })!;
  assert.deepEqual([info.mintAuthority, info.freezeAuthority, info.isHoneypot, info.top10Pct, info.holdersCount], ["no", "yes", null, 32.9547, 19901]);
  const pools = parseTokenPools({ data: [
    { attributes: { address: "P".repeat(43) + "1", name: "a", reserve_in_usd: "500", quote_token_price_usd: "0.8" }, relationships: { base_token: { data: { id: "solana_So11111111111111111111111111111111111111112" } } } },
    { attributes: { address: "P".repeat(43) + "2", name: "b", reserve_in_usd: "9000", base_token_price_usd: "0.81" }, relationships: { base_token: { data: { id: `solana_${MINTS.JUP}` } } } },
  ] }, MINTS.JUP);
  assert.deepEqual(pools.map((p) => [p.reserveUsd, p.side, p.priceUsd]), [[9000, "base", 0.81], [500, "quote", 0.8]]);
  assert.equal(liquidityFromPools(pools), 9500);
  assert.equal(liquidityFromPools([], 42), 42);
  assert.equal(priceFromOhlcv({ data: { attributes: { ohlcv_list: [[1000, 1, 1, 1, 0.5, 1], [1700, 1, 1, 1, 0.7, 1]] } } }, 1650), 0.7);
  assert.equal(priceFromOhlcv({ data: { attributes: { ohlcv_list: [[1000, 1, 1, 1, 0.5, 1]] } } }, 5000), null, "no candle within 10 minutes");
});

test("the Worker proxy forwards only the on-chain paths the app uses", () => {
  assert.ok(isAllowedOnchainPath(tokensMultiPath([MINTS.USDC, MINTS.BONK])));
  assert.ok(isAllowedOnchainPath(tokenInfoPath(MINTS.JUP)));
  assert.ok(!isAllowedOnchainPath("/networks/eth/tokens/0xabc/info"));
  assert.ok(!isAllowedOnchainPath(`/networks/solana/tokens/${MINTS.JUP}/info?x_cg_pro_api_key=1`));
  assert.ok(!isAllowedOnchainPath("/../../simple/price"));
});

/* -------------------------------------------------------------- token math */

test("token amounts: NGN -> USD cents -> base units (rounded down), and back", () => {
  // ₦5,000 at $1 = ₦1,500 -> $3.33 -> 3.33 USDC
  const cents = Math.round((5000 / 1500) * 100);
  assert.equal(cents, 333);
  assert.equal(usdCentsToTokenUnits(cents, 1, 6), 3_330_000n);
  assert.equal(usdCentsToTokenUnits(333, 0.00002, 5), 16_650_000_000n, "BONK (5 decimals): $3.33 / $0.00002 = 166,500 BONK");
  assert.equal(formatTokenAmount(16_650_000_000n, 5), "166,500");
  assert.equal(usdCentsToTokenUnits(1, 3, 6), 3333n, "never overspends (rounds down)");
  assert.equal(tokenUnitsToUsdCents(3_330_000n, 1, 6), 333);
  assert.equal(tokenUnitsToUsdCents(16_650_000_000n, 0.00002, 5), 333);
  assert.equal(formatTokenAmount(1_234_567_891n, 6), "1,234.5678");
  assert.throws(() => usdCentsToTokenUnits(100, 0, 6));
});

test("planTokenTransfer: giver pays fee + the receiver's one-time token account, keeps the SOL reserve", () => {
  const o = { tokenBalance: 10_000_000n, amount: 3_330_000n, solBalance: 3_000_000n, receiverHasAccount: false, fee: 5000n, accountRent: 2_039_280n, reserve: 890_880n };
  assert.deepEqual(planTokenTransfer(o), { ok: true, solCost: 2_044_280n, needsAccount: true });
  assert.equal(planTokenTransfer({ ...o, solBalance: 2_500_000n }).reason, "not-enough-sol");
  assert.equal(planTokenTransfer({ ...o, solBalance: 2_500_000n, receiverHasAccount: true }).ok, true);
  assert.equal(planTokenTransfer({ ...o, amount: 20_000_000n }).reason, "not-enough-token");
  assert.equal(planTokenTransfer({ ...o, amount: 0n }).reason, "amount-too-small");
});

test("transferChecked instruction data is [12, u64 LE amount, decimals]", () => {
  assert.deepEqual([...transferCheckedData(3_330_000n, 6)], [12, 0xd0, 0xcf, 0x32, 0, 0, 0, 0, 0, 6]);
  assert.throws(() => transferCheckedData(0n, 6));
});

/* ------------------------------------------------------------ receipts */

test("receipt: NGN and USD at the block time from CoinGecko range data", () => {
  const t = 1_796_600_000;
  assert.equal(marketChartRangePath("solana", "ngn", t), `/coins/solana/market_chart/range?vs_currency=ngn&from=${t - 900}&to=${t + 900}`);
  const usdRange = { prices: [[(t - 290) * 1000, 99], [(t + 10) * 1000, 100], [(t + 300) * 1000, 101]] };
  const ngnRange = { prices: [[(t + 12) * 1000, 152_000]] };
  const solUsd = nearestPrice(usdRange, t)!;
  assert.equal(solUsd, 100, "closest point to the block time");
  const fx = fxPerUsdAt(nearestPrice(ngnRange, t), solUsd)!;
  assert.equal(fx, 1520);
  const sol = buildReceipt({ asset: { kind: "sol", lamports: "50000000" }, unitUsd: solUsd, pricedAt: t, ngnPerUsd: fx, sources: { unit: "coingecko-range", fx: "coingecko-range" } });
  assert.deepEqual([sol.usdCents, sol.ngn, sol.goal], [500, 7600, null]);
  const usdc = buildReceipt({ asset: { kind: "spl", mint: MINTS.USDC, symbol: "USDC", decimals: 6, units: "3330000" }, unitUsd: 0.9998, pricedAt: t, ngnPerUsd: 1500, goal: { code: "zar", fxPerUsd: 18 }, sources: { unit: "coingecko-range", fx: "coingecko-range" } });
  assert.deepEqual([usdc.usdCents, usdc.ngn, usdc.goal], [333, 4994, { code: "zar", amount: 59.93, fxPerUsd: 18 }]);
  const noFx = buildReceipt({ asset: { kind: "sol", lamports: "50000000" }, unitUsd: 100, pricedAt: t, ngnPerUsd: null, sources: { unit: "binance-1m", fx: null } });
  assert.equal(noFx.ngn, null, "no NGN rate: NGN left blank, never guessed");
  assert.equal(nearestPrice({ prices: [[(t + 2000) * 1000, 1]] }, t), null, "too far from the block time");
});

/* ------------------------------------------------------- on-chain client */

test("OnchainClient: Worker proxy first; falls back to GeckoTerminal when the proxy isn't deployed; caches", async () => {
  const seen: string[] = [];
  const body = { data: [{ attributes: { address: MINTS.USDC, symbol: "USDC", decimals: 6, price_usd: "1.0", total_reserve_in_usd: "900000000" } }] };
  const c = new OnchainClient({
    proxyUrl: "https://worker.example",
    fetcher: async (url) => {
      seen.push(url);
      if (url.startsWith("https://worker.example")) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => body };
    },
  });
  const t = await c.tokens([MINTS.USDC]);
  assert.equal(t[0].symbol, "USDC");
  assert.equal(c.source, "public");
  assert.deepEqual(seen, [`https://worker.example/v1/onchain/networks/solana/tokens/multi/${MINTS.USDC}`, `https://api.geckoterminal.com/api/v2/networks/solana/tokens/multi/${MINTS.USDC}`]);
  await c.tokens([MINTS.USDC]);
  assert.equal(seen.length, 2, "served from cache");
  await c.get(tokenInfoPath(MINTS.USDC)).catch(() => undefined);
  assert.ok(seen[2].startsWith("https://api.geckoterminal.com"), "proxy skipped after it was found missing");
});

test("OnchainClient.check: chain authorities override CoinGecko's, and a thin token is blocked", async () => {
  const mint = MINTS.BONK;
  const routes: Record<string, unknown> = {
    "/tokens/multi/": { data: [{ attributes: { address: mint, symbol: "Bonk", decimals: 5, price_usd: "0.00002", total_reserve_in_usd: "8000" } }] },
    "/info": { data: { attributes: { mint_authority: "no", freeze_authority: "no" } } },
    "/pools": { data: [] },
  };
  const c = new OnchainClient({ fetcher: async (url) => ({ ok: true, status: 200, json: async () => routes[Object.keys(routes).find((k) => url.includes(k))!] }) });
  const r = await c.check(mint, "Bonk", { program: TOKEN_PROGRAM, freezeAuthority: "Fr33ze1111111111111111111111111111111111111", mintAuthority: null });
  assert.equal(r.safety.ok, false);
  assert.deepEqual(r.safety.blocks.map((b) => b.code), ["low-liquidity", "freeze-authority"]);
});

/* ------------------------------------------------------------ attribution */

const SRC = resolve(__dirname, "../../src");

test("attribution: header tagline and GeckoTerminal credit follow CoinGecko's guide, no partnership claims", () => {
  const api = new URL(COINGECKO_API_URL);
  assert.equal(api.origin + api.pathname, "https://www.coingecko.com/en/api");
  assert.equal(api.searchParams.get("utm_source"), "grantly");
  assert.equal(api.searchParams.get("utm_medium"), "referral");
  assert.equal(new URL(GECKOTERMINAL_ATTRIBUTION_URL).hostname, "www.geckoterminal.com");
  const lv = readFileSync(join(SRC, "components/LocalValue.tsx"), "utf8");
  assert.match(lv, /\{APP_NAME\} · Powered by\{" "\}\s*<a href=\{COINGECKO_API_URL\}[^>]*>CoinGecko API<\/a>/);
  assert.match(lv, /On-chain data provided by\{" "\}\s*<a href=\{GECKOTERMINAL_ATTRIBUTION_URL\}[^>]*>GeckoTerminal<\/a>/);
  const layout = readFileSync(join(SRC, "components/Layout.tsx"), "utf8");
  assert.match(layout, /<PoweredByCoinGecko \/>/, "header carries the tagline");
  for (const dir of ["pages", "components", "lib"]) {
    for (const f of readdirSync(join(SRC, dir))) {
      const code = readFileSync(join(SRC, dir, f), "utf8");
      assert.ok(!/partner(ed|ship)? with coingecko|endorsed by coingecko|official data partner|in collaboration with coingecko/i.test(code), `${dir}/${f} makes a partnership/endorsement claim`);
    }
  }
});

test("every screen that shows on-chain token data credits GeckoTerminal", () => {
  const ONCHAIN = /\bonchain\.(tokens|check)\(|<TokenPicker\b|<SafetyBlock\b|\bpriceUsd\b/;
  const missing: string[] = [];
  let screens = 0;
  for (const dir of ["pages", "components"]) {
    for (const f of readdirSync(join(SRC, dir)).filter((n) => n.endsWith(".tsx"))) {
      const code = readFileSync(join(SRC, dir, f), "utf8");
      if (!ONCHAIN.test(code)) continue;
      screens++;
      if (f === "DevDashboard.tsx") continue; // dev-only sample data
      if (!/<GtAttribution\b|<TokenPicker\b|<SafetyBlock\b/.test(code)) missing.push(`${dir}/${f}`);
    }
  }
  assert.ok(screens >= 2, `audited ${screens}`);
  assert.deepEqual(missing, []);
});
