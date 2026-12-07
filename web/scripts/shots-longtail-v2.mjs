// Mobile (360 px) screenshots for Long Tail v2: token picker, safety block, naira-first wish progress, gift receipt.
// Dev-only routes with sample data; CoinGecko, GeckoTerminal and Solana RPC are all mocked (nothing live is touched).
// Run from web/:  NODE_PATH=<dir with playwright> node scripts/shots-longtail-v2.mjs
import { readFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "vite";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const fx = JSON.parse(readFileSync(new URL("./fixtures/coingecko-2026-12-03.json", import.meta.url)));
const out = process.env.SHOTS_OUT || "../screenshots/longtail-v2";
mkdirSync(out, { recursive: true });

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const SCAM = "ScAmPLe1111111111111111111111111111111111111";
const FROZEN = "FRoZEn11111111111111111111111111111111111111";
// Mocked GeckoTerminal / CoinGecko on-chain data (shape of /networks/solana/tokens/multi, /info, /pools).
const tok = {
  [USDC]: { symbol: "USDC", name: "USD Coin", decimals: 6, price_usd: "0.9998", total_reserve_in_usd: "212000000", info: { mint_authority: "yes", freeze_authority: "yes", holders: { count: 4100000, distribution_percentage: { top_10: "38.1" } } } },
  [BONK]: { symbol: "Bonk", name: "Bonk", decimals: 5, price_usd: "0.0000098", total_reserve_in_usd: "18400000", info: { mint_authority: "no", freeze_authority: "no", holders: { count: 980000, distribution_percentage: { top_10: "41.2" } } } },
  [JUP]: { symbol: "JUP", name: "Jupiter", decimals: 6, price_usd: "0.4120", total_reserve_in_usd: "9600000", info: { mint_authority: "no", freeze_authority: "no", holders: { count: 870000, distribution_percentage: { top_10: "47.0" } } } },
  [SCAM]: { symbol: "MOONX", name: "MoonX", decimals: 6, price_usd: null, total_reserve_in_usd: "1850", info: { mint_authority: "yes", freeze_authority: "no", holders: { count: 61, distribution_percentage: { top_10: "96.4" } } } },
  [FROZEN]: { symbol: "LOCK", name: "Lockable", decimals: 6, price_usd: "0.031", total_reserve_in_usd: "240000", info: { mint_authority: "no", freeze_authority: "yes" } },
};
const multi = (mints) => ({ data: mints.filter((m) => tok[m]).map((m) => ({ id: `solana_${m}`, type: "token", attributes: { address: m, ...tok[m], info: undefined, coingecko_coin_id: null, image_url: null } })) });
const info = (m) => ({ data: { id: `solana_${m}`, type: "token", attributes: { address: m, ...tok[m].info, is_honeypot: "unknown" } } });
const pools = (m) => ({ data: [{ id: "p", type: "pool", attributes: { address: "Poo1111111111111111111111111111111111111111", name: `${tok[m].symbol} / SOL`, reserve_in_usd: tok[m].total_reserve_in_usd, base_token_price_usd: tok[m].price_usd }, relationships: { base_token: { data: { id: `solana_${m}` } } } }] });

// Placeholder Firebase web config so the app boots in dev; every googleapis request is aborted below.
Object.assign(process.env, {
  VITE_FIREBASE_API_KEY: "demo-placeholder", VITE_FIREBASE_AUTH_DOMAIN: "demo.firebaseapp.com", VITE_FIREBASE_PROJECT_ID: "demo-grantly",
  VITE_FIREBASE_STORAGE_BUCKET: "demo.firebasestorage.app", VITE_FIREBASE_MESSAGING_SENDER_ID: "0", VITE_FIREBASE_APP_ID: "1:0:web:0",
  VITE_SOLANA_CLUSTER: "mainnet-beta", VITE_WORKER_URL: "",
});
const server = await createServer({ server: { port: 5189, strictPort: true }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: "Africa/Lagos", locale: "en-NG", colorScheme: "dark" });
const hits = { coingecko: 0, geckoterminal: 0, rpc: 0 };
const cors = { "access-control-allow-origin": "*" };
await ctx.route(/^https:\/\/[a-z]+\.googleapis\.com\//, (r) => r.abort());
await ctx.route(/api\.coingecko\.com\/api\/v3\/simple\/price/, (r) => { hits.coingecko++; r.fulfill({ json: fx.simple, headers: cors }); });
await ctx.route(/api\.coingecko\.com\/api\/v3\/coins\/solana\/market_chart/, (r) => { hits.coingecko++; r.fulfill({ json: fx.chart, headers: cors }); });
await ctx.route(/api\.geckoterminal\.com\/api\/v2\//, (r) => {
  hits.geckoterminal++;
  const u = new URL(r.request().url());
  let m;
  if ((m = /\/tokens\/multi\/([^/?]+)/.exec(u.pathname))) return r.fulfill({ json: multi(m[1].split(",")), headers: cors });
  if ((m = /\/tokens\/([^/]+)\/info$/.exec(u.pathname)) && tok[m[1]]) return r.fulfill({ json: info(m[1]), headers: cors });
  if ((m = /\/tokens\/([^/]+)\/pools$/.exec(u.pathname)) && tok[m[1]]) return r.fulfill({ json: pools(m[1]), headers: cors });
  return r.fulfill({ status: 404, json: { errors: [{ status: "404" }] }, headers: cors });
});
// Solana JSON-RPC: a sample wallet with 0.42 SOL; the receiver has no USDC account yet.
await ctx.route(/^https:\/\/(solana-rpc\.publicnode\.com|api\.mainnet-beta\.solana\.com|solana\.leorpc\.com|api\.devnet\.solana\.com)/, async (r) => {
  hits.rpc++;
  const body = JSON.parse(r.request().postData() || "{}");
  const one = (b) => {
    const res = { getBalance: { context: { slot: 1 }, value: 420_000_000 }, getMinimumBalanceForRentExemption: b.params?.[0] === 165 ? 2039280 : 890880, getAccountInfo: { context: { slot: 1 }, value: null }, getLatestBlockhash: { context: { slot: 1 }, value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 1 } }, getFeeForMessage: { context: { slot: 1 }, value: 5000 } }[b.method];
    return { jsonrpc: "2.0", id: b.id, result: res ?? null };
  };
  r.fulfill({ json: Array.isArray(body) ? body.map(one) : one(body), headers: cors });
});
// Freeze "now" just after the recorded CoinGecko data so "updated X ago" reads naturally.
await ctx.addInitScript(() => { const T = 1796258300000; const real = Date.now.bind(Date); const off = T - real(); Date.now = () => real() + off; });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const base = "http://localhost:5189";

// 1) Token picker
await page.goto(base + "/__tokens");
await page.waitForSelector("#pay-title", { timeout: 30000 });
await page.waitForSelector(".token-item >> nth=5", { timeout: 20000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/1-token-picker.png` });

// 2) Safety block: tap the unpriced, thin token
await page.getByRole("radio", { name: /MOONX/ }).click();
await page.waitForSelector(".safety-block", { timeout: 20000 });
await page.waitForTimeout(400);
await page.evaluate(() => { const s = [...document.querySelectorAll(".sheet")].pop(); s?.scrollTo(0, s.scrollHeight); });
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/2-safety-block.png` });

// 2b) Freeze-authority token is blocked too
await page.getByRole("radio", { name: /LOCK/ }).click();
await page.waitForSelector(".safety-block >> text=freeze", { timeout: 20000 });
await page.evaluate(() => { const s = [...document.querySelectorAll(".sheet")].pop(); s?.scrollTo(0, s.scrollHeight); });
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/2b-safety-block-freeze.png` });

// 3) Give ₦5,000 in USDC (quote in NGN, sent directly, one-time account)
await page.goto(base + "/__give-usdc");
await page.waitForSelector(".worth-big", { timeout: 30000 });
await page.waitForTimeout(900);
await page.evaluate(() => document.querySelector(".sheet")?.scrollTo(0, 200));
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/3-give-ngn-in-usdc.png` });

// 4) Naira-first wish progress on the feed
await page.goto(base + "/__dashboard");
await page.waitForSelector(".goal-line", { timeout: 30000 });
await page.waitForTimeout(700);
const scrollToAmaka = () => page.evaluate(() => {
  const el = document.querySelectorAll(".post")[1];
  const head = document.querySelector(".topbar-wrap")?.getBoundingClientRect().height ?? 0;
  window.scrollTo(0, (el?.getBoundingClientRect().top ?? 0) + window.scrollY - head - 8);
});
await scrollToAmaka();
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/4-ngn-wish-progress.png` });

// 4b) Same naira wish seen by a viewer who uses rand: converted live with CoinGecko
await page.evaluate(() => localStorage.setItem("grantly-fiat", "zar"));
await page.reload();
await page.waitForSelector(".goal-line", { timeout: 30000 });
await page.waitForSelector(".post >> nth=1 >> .local-line", { timeout: 20000 });
await page.waitForTimeout(500);
await scrollToAmaka();
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/4b-ngn-wish-seen-in-zar.png` });
await page.evaluate(() => localStorage.setItem("grantly-fiat", "ngn"));

// 5) Gift receipt (NGN + USD at block time)
await page.goto(base + "/__receipt");
await page.waitForSelector(".receipt", { timeout: 30000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/5-gift-receipt.png` });

console.log(JSON.stringify({ hits, errors }));
await browser.close();
await server.close();
