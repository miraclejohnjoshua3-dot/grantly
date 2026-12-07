# Grantly: Long Tail submission draft (Consumer Apps with CoinGecko Data)

Listing: https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data
Deadline: **2026-12-15 23:59 UTC** (00:59 WAT on 16 Dec). Winners announced 22 Dec.
Free Analyst key form: https://tally.so/r/4arjxO, **by 2026-12-12 23:59 UTC**.

## Fields to fill on Superteam Earn

- **Project name:** Grantly: Wishes, granted.
- **Live app / demo link:** https://grantly-app.web.app (Solana mainnet). Local Value is live; the 7 Dec v2 features below go live once rules, Worker and Hosting are deployed (pending approval).
- **GitHub repo:** https://github.com/miraclejohnjoshua3-dot/grantly (push of the 7 Dec changes pending approval)
- **Demo video (≤ 3 min, public link):** https://www.youtube.com/watch?v=USXAtUaxW70 (Local Value; re-record for v2 if time allows)
- **Track:** Consumer Apps (one project, one track)

### One-line pitch
Grantly lets people post real, specific wishes (an exam fee, a broken shop freezer) and lets anyone grant them on Solana. CoinGecko data is the core of giving: wishes are asked in naira, gifts can be paid in any safe Solana token, and every gift gets a receipt in naira and dollars at the moment it landed.

### Description (paste)
Grantly is a mobile-first giving app on Solana. Receivers post a specific need with proof (a fee slip, a quote), and givers grant it from a non-custodial in-app Solana wallet. Each gift is a SOL transfer verified on-chain before it counts. Receivers are never ranked. Givers earn ranks and badges.

**New since 1 Dec: Local Value, powered by the CoinGecko API.** People new to crypto don't think in SOL. A giver in Lagos thinks "₦5,000". Local Value:
- shows every wish's progress in the viewer's own currency (15 currencies, auto-detected, one-tap picker);
- lets givers give in naira (or USD), converting to SOL at the live CoinGecko price, and shows "Your gift is worth ₦5,000 · $3.69 · covers 11% of what Amaka still needs" before signing;
- shows a 24-hour SOL sparkline with one plain sentence ("SOL is 2.2% cheaper than yesterday, so the same amount sends a little more SOL today") and warns on big moves;
- lets receivers price a wish in naira, saved at today's rate with the rate shown;
- survives rate limits: one call prices all currencies, with caching, request sharing, 429 back-off and a labelled last-known price. The key stays server-side in the Worker proxy.

**New since 7 Dec: CoinGecko at the core of the giving flow.**
- **Naira-first wishes:** a wish is asked and stored in NGN (or the receiver's currency) with the CoinGecko rate at posting and its USD value. Progress is counted in naira and shown live in the viewer's own currency. Old USD wishes keep working.
- **Pay with any Solana token:** USDC, USDT, BONK, JUP or anything in the wallet, priced with CoinGecko on-chain data (`tokens/multi`, `tokens/{mint}/info`, `tokens/{mint}/pools`) and quoted in naira. A safety check blocks tokens with no CoinGecko price, under $10,000 liquidity, an active freeze authority (regulated USDC/USDT excepted, with a note), honeypots and Token-2022, and explains why in plain words ("This token can't be safely valued…"). The token is sent directly to the receiver (their token account is created if needed). No swap is used: a Jupiter swap signed by an in-browser key on mainnet was judged too risky to finish safely, so there is no slippage.
- **Gift receipts:** the verifier values each gift at the transaction's block time (CoinGecko `market_chart/range`, or the pool's on-chain minute candle) and saves NGN + USD with the gift.
- **The verifier accepts token gifts:** SPL `transferChecked` from the giver's account into the receiver's, one mint per gift, with the safety check re-run server-side.
- Attribution: "Grantly · Powered by CoinGecko API" in the header, "Price data by CoinGecko" by prices, "On-chain data provided by GeckoTerminal" by token data. No partnership claimed.

CoinGecko endpoints: `/simple/price` (SOL in 15 vs_currencies + 24h change), `/coins/solana/market_chart` (24h trend), `/coins/{id}/market_chart/range` (block-time gift receipts in the Worker), and the on-chain endpoints for network `solana`: `tokens/multi`, `tokens/{mint}/info`, `tokens/{mint}/pools`, `pools/{pool}/ohlcv/minute`, `simple/networks/solana/token_price`. Solana: non-custodial wallets, in-browser signed SOL and SPL token transfers (associated token accounts, `transferChecked`), on-chain verification of both, Solana Pay top-ups, mainnet.

### What was built from 1 Dec (honest scope)
- Grantly's base app (wallets, wishes, giving, verification, ranks) was first built on 2 Dec 2026.
- The Local Value feature (all CoinGecko-driven parts listed above, the Worker market proxy, 9 new unit tests and the screenshots) was built on 3 Dec 2026, in a separate copy so the live app was untouched.
- Long Tail v2 (naira-first wishes, pay with any Solana token + safety check, SPL gift verification, block-time receipts, header attribution, 29 new unit tests, screenshots in `screenshots/longtail-v2/`) was built on 7 Dec 2026, locally; deploy pending approval.

## Demo video script (≤ 3:00, recorded on an Android phone)

**Setup before recording:** on the Local Value deployment, have two accounts ready: a *receiver* with one open wish and a *giver* with devnet SOL (faucet.solana.com). Phone in dark mode, Do Not Disturb on, brightness up. Record with Android's built-in screen recorder (swipe down → Screen record → with microphone), or record the screen and add voice-over later. Keep it to one take per scene.

| Time | On screen | Say |
|---|---|---|
| 0:00–0:15 | Grantly home feed | "This is Grantly. People post real, specific wishes, like a nursing exam fee or a broken shop freezer, and anyone can grant them in SOL on Solana. But most people here don't think in SOL or dollars. They think in naira." |
| 0:15–0:40 | Point at "≈ ₦70.5K of ₦115.3K in NGN" on cards, then tap the 🌐 NGN chip and show the picker | "So every wish now shows in your own money, using live CoinGecko prices. It picked naira from my phone automatically. I can switch to rand, rupees, euros: 15 currencies, all from one CoinGecko call." |
| 0:40–1:30 | Tap **Give** on a wish → NGN tab → tap ₦5,000 → point at "Your gift is worth ₦5,000 · $3.69" and "covers 11%" → scroll to the sparkline | "I give in naira. Five thousand naira. Grantly converts it to SOL at the live price, shows exactly what it's worth, and that it covers 11% of what Amaka still needs. Down here is SOL's last 24 hours from CoinGecko, in plain words: SOL is cheaper than yesterday, so my naira sends a bit more SOL today. No charts to read, no jargon." |
| 1:30–2:00 | Tap **Give ₦5,000** → unlock with password → "Sending on Solana…" → success screen → tap the explorer link briefly | "It's a real Solana transfer, signed right here in my non-custodial wallet. Then our verifier checks it on-chain before it counts. Here it is on the Solana explorer." |
| 2:00–2:35 | Switch to the receiver account → **Share a wish** → NGN → type 120000 → point at "Saved as $88.48 at today's rate" | "Receivers can ask in naira too. A hundred and twenty thousand naira is saved at today's CoinGecko rate, and every giver sees it in their own currency." |
| 2:35–3:00 | Back to the feed, the wish shows its naira progress; end on the logo | "Grantly, with CoinGecko data: give and ask in your own money, on Solana. Built for people who've never used crypto. Wishes, granted." |

Tips: speak slowly. If the video runs over, cut the explorer moment. Upload to YouTube as **Unlisted** and check the link opens in a private window.

## Checklist before submitting
- [ ] Public GitHub repo with this folder. Make sure `web/.env.local`, `worker/.dev.vars` and any key are NOT committed (they're git-ignored). `web/.env.production` holds only public Firebase web config.
- [ ] Analyst key requested via the form (by 12 Dec) and stored only as the Worker secret `COINGECKO_API_KEY` (`COINGECKO_API_PLAN = "pro"`).
- [ ] Long Tail v2 deployed in order: Firestore rules → Worker → Hosting (needs approval).
- [ ] Push the 7 Dec changes to GitHub (needs approval).
- [ ] Demo video uploaded and public-with-link.
- [ ] README shows the screenshots and the "How CoinGecko API is used" and "How Solana is used" sections.
- [ ] Optional: post progress on X tagging @coingecko_api and @superteam.
