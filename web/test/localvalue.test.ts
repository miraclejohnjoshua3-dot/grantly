/** Local Value (2026-12-03): CoinGecko price conversion, parsing, trend and the cached, rate-limit-aware client. */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { MarketClient, RateLimitedError, type KV, type MarketFetch } from "../src/lib/market";
import {
  coingeckoBase, coingeckoHeaders, coingeckoPlan, fiatPerUsd, fiatToUsdCents, formatFiat, guessFiat, parseFiatInput, parseMarketChart,
  parseSimplePrice, sharePercent, simplePricePath, sparklinePath, trendOf, trendSentence, usdCentsToFiat,
} from "../src/shared/localMoney";
import { usdCentsToLamports } from "../src/shared/solMath";

// Real CoinGecko /simple/price response captured 2026-12-03 00:37 UTC (trimmed to 3 currencies).
const SIMPLE = { solana: { usd: 70.71, usd_24h_change: -2.200578099367952, ngn: 95897, ngn_24h_change: -2.2366198984837204, zar: 1228.81, zar_24h_change: -2.5546876593608303, last_updated_at: 1796258257 } };

test("parseSimplePrice keeps valid rates and 24h changes, rejects junk", () => {
  const s = parseSimplePrice(SIMPLE, 1)!;
  assert.equal(s.rates.usd, 70.71);
  assert.equal(s.rates.ngn, 95897);
  assert.equal(s.change24h.ngn.toFixed(2), "-2.24");
  assert.equal(s.updatedAt, 1796258257000);
  assert.equal(s.source, "CoinGecko");
  assert.equal(parseSimplePrice({}), null);
  assert.equal(parseSimplePrice({ solana: { usd: 0 } }), null);
  assert.equal(parseSimplePrice({ solana: { usd: "70" } }), null);
  assert.equal(parseSimplePrice({ status: { error_code: 429 } }), null);
  assert.equal(parseSimplePrice({ solana: { usd: 70, ngn: -5 } })!.rates.ngn, undefined);
});

test("USD <-> local currency through SOL prices", () => {
  const s = parseSimplePrice(SIMPLE)!;
  // $1 = 95897 / 70.71 NGN ≈ 1356.20
  assert.equal(fiatPerUsd(s, "ngn")!.toFixed(2), "1356.20");
  assert.equal(fiatPerUsd(s, "usd"), 1);
  assert.equal(fiatPerUsd(s, "eur"), null, "missing currency is unknown, not zero");
  assert.equal(fiatPerUsd(null, "ngn"), null);
  // $85.00 wish ≈ ₦115,277
  assert.equal(Math.round(usdCentsToFiat(8500, s, "ngn")!), 115277);
  // ₦5,000 gift = $3.69
  assert.equal(fiatToUsdCents(5000, s, "ngn"), 369);
  assert.equal(fiatToUsdCents(-1, s, "ngn"), null);
  assert.equal(fiatToUsdCents(5000, s, "eur"), null);
  // round trip within a cent
  for (const c of [100, 369, 8500, 123456]) assert.ok(Math.abs(fiatToUsdCents(usdCentsToFiat(c, s, "zar")!, s, "zar")! - c) <= 1);
  // ₦5,000 -> SOL: 369 cents at $70.71 = 0.05218498 SOL (rounded down, never overspend)
  assert.equal(usdCentsToLamports(fiatToUsdCents(5000, s, "ngn")!, s.rates.usd), 52_184_980n);
});

test("parseFiatInput follows each currency's decimals", () => {
  assert.equal(parseFiatInput("5,000", "ngn"), 5000);
  assert.equal(parseFiatInput("₦25000", "ngn"), 25000);
  assert.equal(parseFiatInput("5000.50", "ngn"), null, "naira gifts are whole numbers");
  assert.equal(parseFiatInput("12.50", "zar"), 12.5);
  assert.equal(parseFiatInput("12.505", "zar"), null);
  assert.equal(parseFiatInput("abc", "usd"), null);
  assert.equal(parseFiatInput("", "usd"), null);
});

test("formatFiat, sharePercent, guessFiat", () => {
  assert.equal(formatFiat(5000, "ngn"), "₦5,000");
  assert.equal(formatFiat(12.5, "usd"), "$12.50");
  assert.equal(formatFiat(7_500_000, "ngn", { compact: true }), "₦7.5M");
  assert.equal(formatFiat(null, "ngn"), "…");
  assert.equal(sharePercent(369, 3360), 11);
  assert.equal(sharePercent(1, 1_000_000), 1, "any gift shows at least 1%");
  assert.equal(sharePercent(9000, 3360), 100);
  assert.equal(sharePercent(0, 100), 0);
  assert.equal(guessFiat("Africa/Lagos", "en-US"), "ngn");
  assert.equal(guessFiat("UTC", "en-ZA"), "zar");
  assert.equal(guessFiat("UTC", "en"), "usd");
});

test("trend, plain-language sentence and sparkline", () => {
  const pts = parseMarketChart({ prices: [[3, 70.7], [1, 72.4], [2, 73.1], [4, "bad"]] });
  assert.deepEqual(pts.map((p) => p.t), [1, 2, 3]);
  const t = trendOf(pts)!;
  assert.equal(t.direction, "down");
  assert.equal(t.max, 73.1);
  assert.equal(t.changePct.toFixed(2), "-2.35");
  assert.match(trendSentence(-2.2, "Amaka"), /cheaper.*more SOL/);
  assert.match(trendSentence(3, "Amaka"), /pricier.*less SOL/);
  assert.match(trendSentence(-9, "Amaka"), /moving a lot today: Amaka's gift/);
  assert.match(trendSentence(0.1, "Amaka"), /barely moved/);
  assert.equal(trendOf(pts.slice(0, 1)), null);
  const d = sparklinePath(pts, 100, 20, 0);
  assert.ok(d.startsWith("M0.0 "));
  assert.equal(d.split("L").length, 3);
  const many = parseMarketChart({ prices: Array.from({ length: 289 }, (_, i) => [i, 70 + i / 100]) }, 48);
  assert.equal(many.length, 48);
  assert.equal(many[47].t, 288, "keeps the latest point");
});

test("API access: keyless, demo key, pro key", () => {
  assert.equal(coingeckoPlan("", "pro"), "public");
  assert.equal(coingeckoPlan("k", undefined), "demo");
  assert.equal(coingeckoPlan("k", "pro"), "pro");
  assert.equal(coingeckoBase("demo"), "https://api.coingecko.com/api/v3");
  assert.equal(coingeckoBase("pro"), "https://pro-api.coingecko.com/api/v3");
  assert.equal(coingeckoHeaders("demo", "k")["x-cg-demo-api-key"], "k");
  assert.equal(coingeckoHeaders("pro", "k")["x-cg-pro-api-key"], "k");
  assert.equal(Object.keys(coingeckoHeaders("public", "")).length, 1);
  assert.match(simplePricePath(["usd", "ngn"]), /vs_currencies=usd,ngn&include_24hr_change=true/);
});

function memStore(): KV & { m: Map<string, string> } {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

test("MarketClient caches, dedupes, backs off on 429 and serves stale data", async () => {
  let now = 1_000_000;
  let mode: "ok" | "429" | "500" = "ok";
  const seen: { url: string; headers?: Record<string, string> }[] = [];
  const fetcher: MarketFetch = async (url, init) => {
    seen.push({ url, headers: init?.headers });
    if (mode === "429") return { ok: false, status: 429, headers: { get: () => null }, json: async () => ({}) };
    if (mode === "500") return { ok: false, status: 500, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => SIMPLE };
  };
  const store = memStore();
  const c = new MarketClient({ fetcher, storage: store, now: () => now, plan: "demo", apiKey: "demo-key" });

  const [a, b] = await Promise.all([c.snapshot(), c.snapshot()]);
  assert.equal(c.calls, 1, "concurrent callers share one request");
  assert.equal(a.value.rates.ngn, 95897);
  assert.equal(b.stale, false);
  assert.equal(seen[0].headers?.["x-cg-demo-api-key"], "demo-key");
  assert.ok(seen[0].url.startsWith("https://api.coingecko.com/api/v3/simple/price?ids=solana"));

  now += 30_000;
  await c.snapshot();
  assert.equal(c.calls, 1, "fresh for 60 s");

  now += 61_000;
  mode = "429";
  const s = await c.snapshot();
  assert.equal(s.stale, true, "rate-limited: last good data, marked stale");
  assert.equal(s.value.rates.usd, 70.71);
  assert.equal(c.calls, 2);
  await c.snapshot();
  assert.equal(c.calls, 2, "no requests during the cool-down");

  now += 61_000;
  mode = "ok";
  const r = await c.snapshot();
  assert.equal(r.stale, false);
  assert.equal(c.calls, 3);

  // A new client (page reload) starts from storage.
  const c2 = new MarketClient({ fetcher, storage: store, now: () => now });
  await c2.snapshot();
  assert.equal(c2.calls, 0);

  // Nothing cached and rate-limited: the error says so (the app then falls back to Binance/Jupiter for USD).
  const c3 = new MarketClient({ fetcher, storage: null, now: () => now });
  mode = "429";
  await assert.rejects(c3.snapshot(), RateLimitedError);
  mode = "500";
  now += 10 * 60_000;
  await assert.rejects(c3.snapshot(), /HTTP 500/);
});

test("MarketClient uses the proxy when set (key stays server-side)", async () => {
  const urls: string[] = [];
  const c = new MarketClient({
    fetcher: async (url, init) => {
      urls.push(url);
      assert.equal(init?.headers?.["x-cg-demo-api-key"], undefined);
      return { ok: true, status: 200, json: async () => (url.endsWith("/chart") ? { prices: [[1, 70], [2, 71]] } : SIMPLE) };
    },
    proxyUrl: "https://grantly-verifier.example.workers.dev/",
  });
  await c.snapshot();
  const ch = await c.chart24h();
  assert.deepEqual(urls, ["https://grantly-verifier.example.workers.dev/v1/market/price", "https://grantly-verifier.example.workers.dev/v1/market/chart"]);
  assert.equal(ch.value.length, 2);
});

test("formatFiat compactFrom keeps paired numbers in one style", () => {
  assert.equal(formatFiat(70522, "ngn", { compact: true, compactFrom: 1000 }), "₦70.5K");
  assert.equal(formatFiat(70522, "ngn", { compact: true }), "₦70,522");
});
