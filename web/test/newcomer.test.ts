/**
 * Polish for the CoinGecko Long Tail entry (2026-12-03): plain-language helpers, price-health states, and an
 * audit that every screen showing CoinGecko-derived values carries a "Price data by CoinGecko" credit.
 */
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { EXPLAIN, JARGON, sendingSentence } from "../src/lib/explainers";
import { COINGECKO_ATTRIBUTION_URL, formatTinyFiat, lamportsToFiat, priceState } from "../src/shared/localMoney";

test("network fee in local money: tiny amounts read as 'less than'", () => {
  // 5,000 lamports at $70.71/SOL and ₦1,356.20 per $1 ≈ ₦0.48
  const ngn = lamportsToFiat(5000n, 70.71, 1356.2)!;
  assert.ok(ngn > 0.47 && ngn < 0.49, String(ngn));
  assert.equal(formatTinyFiat(ngn, "ngn"), "less than ₦1");
  const usd = lamportsToFiat(5000, 70.71, 1)!;
  assert.equal(formatTinyFiat(usd, "usd"), "less than $0.01");
  assert.equal(formatTinyFiat(2500, "ngn"), "₦2,500");
  assert.equal(formatTinyFiat(0, "usd"), "$0.00");
  assert.equal(formatTinyFiat(null, "usd"), "…");
});

test("lamportsToFiat refuses missing or bad prices instead of showing a wrong number", () => {
  assert.equal(lamportsToFiat(5000n, null, 1), null);
  assert.equal(lamportsToFiat(5000n, 70, undefined), null);
  assert.equal(lamportsToFiat(5000n, 0, 1), null);
  assert.equal(lamportsToFiat(5000n, Number.NaN, 1), null);
  assert.equal(lamportsToFiat(1_000_000_000n, 70, 2)!, 140);
});

test("price banner states: loading, ok, last-known, unavailable", () => {
  assert.equal(priceState(false, false, null), "loading");
  assert.equal(priceState(true, false, null), "ok");
  assert.equal(priceState(true, true, "429"), "stale");
  assert.equal(priceState(false, false, "CoinGecko HTTP 500"), "down");
});

test("explainers are short, plain and jargon-free", () => {
  for (const [k, e] of Object.entries(EXPLAIN)) {
    assert.ok(e.q.endsWith("?"), `${k} question`);
    assert.ok(e.a.length <= 260, `${k} answer is ${e.a.length} chars`);
    for (const w of JARGON) assert.ok(!e.a.toLowerCase().includes(w), `${k} uses jargon "${w}"`);
  }
  assert.equal(sendingSentence("₦5,000", "0.0532", "Ada"), "You're sending about ₦5,000 (0.0532 SOL) to Ada.");
});

test("attribution link follows CoinGecko's guide (coingecko.com + optional referral UTM)", () => {
  const u = new URL(COINGECKO_ATTRIBUTION_URL);
  assert.equal(u.hostname, "www.coingecko.com");
  assert.equal(u.searchParams.get("utm_medium"), "referral");
});

// Compiled to lib-test/test/, so the sources are two levels up.
const SRC = resolve(__dirname, "../../src");
/** Anything that renders a value computed from CoinGecko prices. */
const CG_VALUES = /<LocalProgress\b|<LocalAmount\b|<UsdSol\b|\busdOf\(|<SolTrend\b|\btoLocal\(|<PostCard\b|\bfiatPerUsd\(|\bamountUsd\b/;
/** A visible credit on the same screen. */
const CREDIT = /<CgAttribution\b|<PriceNote\b|<PriceSourceCredit\b|<CurrencySheet\b/;
/** Building blocks that are always placed on a screen that carries the credit (checked through their users). */
const BLOCKS = new Set(["components/LocalValue.tsx", "components/Money.tsx", "components/PostCard.tsx"]);

test("every screen that shows CoinGecko-derived values carries 'Price data by CoinGecko'", () => {
  const missing: string[] = [];
  let screens = 0;
  for (const dir of ["pages", "components"]) {
    for (const f of readdirSync(join(SRC, dir)).filter((n) => n.endsWith(".tsx"))) {
      const rel = `${dir}/${f}`;
      if (BLOCKS.has(rel)) continue;
      const code = readFileSync(join(SRC, dir, f), "utf8");
      if (!CG_VALUES.test(code)) continue;
      screens++;
      if (rel === "pages/DevPreview.tsx") continue; // dev-only gallery, never shipped
      if (!CREDIT.test(code)) missing.push(rel);
    }
  }
  assert.ok(screens >= 6, `expected to audit at least 6 screens, saw ${screens}`);
  assert.deepEqual(missing, [], `missing CoinGecko credit: ${missing.join(", ")}`);
  // The credit itself is the linked text from the guide.
  const lv = readFileSync(join(SRC, "components/LocalValue.tsx"), "utf8");
  assert.match(lv, /Price data by\{" "\}\s*<a href=\{COINGECKO_ATTRIBUTION_URL\}/);
});
