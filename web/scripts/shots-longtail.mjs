// Headless phone screenshots of the Local Value feature (dev-only routes, sample data, no real accounts).
// Run from web/:  NODE_PATH=<dir with playwright> node scripts/shots-longtail.mjs
import { readFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "vite";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const fx = JSON.parse(readFileSync(new URL("./fixtures/coingecko-2026-12-03.json", import.meta.url)));
const out = process.env.SHOTS_OUT || "../screenshots-local";
mkdirSync(out, { recursive: true });
const server = await createServer({ server: { port: 5188, strictPort: true }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: "Africa/Lagos", locale: "en-NG", colorScheme: "dark" });
const cg = { simple: 0, chart: 0 };
// Never talk to the live Firebase project from screenshots (dev routes use sample data).
await ctx.route(/^https:\/\/[a-z]+\.googleapis\.com\//, (r) => r.abort());
await ctx.route(/api\.coingecko\.com\/api\/v3\/simple\/price/, (r) => { cg.simple++; r.fulfill({ json: fx.simple, headers: { "access-control-allow-origin": "*" } }); });
await ctx.route(/api\.coingecko\.com\/api\/v3\/coins\/solana\/market_chart/, (r) => { cg.chart++; r.fulfill({ json: fx.chart, headers: { "access-control-allow-origin": "*" } }); });
// Freeze "now" just after the recorded data so "updated X ago" reads naturally.
await ctx.addInitScript(() => { const T = 1796258300000; const real = Date.now.bind(Date); const off = T - real(); Date.now = () => real() + off; });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const base = "http://localhost:5188";

await page.goto(base + "/__dashboard");
await page.waitForSelector(".local-line", { timeout: 20000 });
await page.waitForTimeout(700);
await page.screenshot({ path: `${out}/1-feed-local-currency.png` });

await page.goto(base + "/__give");
await page.waitForSelector(".sparkline path", { timeout: 20000 });
await page.getByRole("button", { name: "₦5,000" }).click();
await page.waitForSelector(".worth-big");
await page.waitForTimeout(500);
await page.evaluate(() => document.querySelector(".sheet")?.scrollTo(0, 120));
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/2-give-in-naira-with-trend.png` });

await page.goto(base + "/__compose");
await page.waitForSelector("#need-amount");
await page.fill("textarea", "Final-year nursing exam fee due on Friday. I have the receipt and my school ID attached.");
await page.fill("#need-amount", "120000");
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/3-wish-priced-in-naira.png` });

await page.goto(base + "/__dashboard");
await page.waitForSelector(".local-line");
await page.getByRole("button", { name: /Change currency/ }).first().click();
await page.waitForSelector(".cur-list");
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/4-currency-picker.png` });

console.log(JSON.stringify({ coingeckoCalls: cg, errors }));
await browser.close();
await server.close();
