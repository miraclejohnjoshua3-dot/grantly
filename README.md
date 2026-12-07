# Grantly · Wishes, granted.

**Grantly · Powered by [CoinGecko API](https://www.coingecko.com/en/api?utm_source=grantly&utm_medium=referral)**

Grantly is a mobile-first giving app on Solana. **Receivers** post a specific wish (an exam fee, a broken shop freezer) with proof. **Givers** grant it in **their own local currency** (naira by default in Nigeria), and the gift is **paid in SOL** from a non-custodial wallet that lives in the giver's browser.

## Live app

**https://grantly-app.web.app**, running on **Solana mainnet**. Gifts move **real SOL**, and transfers can't be reversed.

## Judges: try it

- **Live app:** https://grantly-app.web.app (Solana **mainnet**, real SOL). Sign up with any email (choose *Giver* to try the give screen). You don't need SOL to look around: every wish, the currency picker and the give screen (amount in naira, SOL equivalent, fee in naira, 24h chart) work with an empty wallet. Sending needs real SOL.
- **Demo video (under 3 min):** https://www.youtube.com/watch?v=USXAtUaxW70
- **What's sample data in the video:** the wishes and the wallet balance shown in the video are sample data (the app's dev preview routes), so the flow can be shown without moving anyone's money. Prices, conversions and the chart are live CoinGecko data. The live app shows only wishes real users have posted, so it may look quiet.
- **Gift recording is live (since 3 Dec 2026).** The gift-verifier Worker runs at https://grantly-verifier.grantly-app.workers.dev (`/health` → `{"ok":true,"cluster":"mainnet-beta","project":"grantly-app"}`). After a gift lands on Solana, the app sends its signature to the Worker, which checks it on-chain before it counts toward the wish total, ranks and Top Givers. Finalization takes a few seconds; a gift that can't be checked yet stays *pending* on the giver's device and is retried automatically. Honest note: as of 3 Dec the Worker is deployed and healthy but hasn't recorded a real gift yet.
- **Run it yourself in three commands** (no keys, no accounts to create; uses the public web config of the live project):

  ```bash
  git clone https://github.com/miraclejohnjoshua3-dot/grantly && cd grantly
  npm --prefix web install
  npm run demo            # builds web/ and serves it at http://localhost:4173
  ```

## Built for people new to crypto

- Amounts show in **your own money** (naira auto-detected in Nigeria, 15 currencies) next to SOL.
- The give screen says it in one sentence: *"You're sending about ₦5,000 (0.052184 SOL) to Amaka."* The network fee is shown in naira too ("less than ₦1").
- Tap-to-open plain answers: *What is SOL? · What's a network fee? · Why does the amount in SOL change? · Why does it say ≈ USDT? · How do I get SOL?*
- If CoinGecko or the Solana network can't be reached, the app says so in plain words, falls back to US dollars, keeps the last known price (with its age), and offers **Retry**. Giving is disabled only when no SOL price is available at all.

## Screenshots

**Long Tail v2 (7 Dec): naira-first wishes, pay with any Solana token, gift receipts** (360 px, sample data, mocked prices):

| Token picker | Safety block | Give ₦5,000 in USDC | Naira wish progress | Same wish in ZAR | Gift receipt |
|---|---|---|---|---|---|
| ![Token picker](screenshots/longtail-v2/1-token-picker.png) | ![Unsafe token blocked](screenshots/longtail-v2/2-safety-block.png) | ![Give in naira, pay in USDC](screenshots/longtail-v2/3-give-ngn-in-usdc.png) | ![Wish asked in NGN](screenshots/longtail-v2/4-ngn-wish-progress.png) | ![Converted live to ZAR](screenshots/longtail-v2/4b-ngn-wish-seen-in-zar.png) | ![Receipt in NGN and USD](screenshots/longtail-v2/5-gift-receipt.png) |

**Local Value (3 Dec):**

| Landing | Feed in naira | Give in naira + 24h chart | Wish priced in naira |
|---|---|---|---|
| ![Landing](docs/screenshots/0-landing-dark.png) | ![Feed priced in naira](docs/screenshots/1-feed-local-currency.png) | ![Give sheet in naira with 24h SOL chart](docs/screenshots/2-give-in-naira-with-trend.png) | ![Receiver prices a wish in naira](docs/screenshots/3-wish-priced-in-naira.png) |

## How the CoinGecko API is used

Grantly uses CoinGecko's **free public API**, called **straight from the browser with no API key** (`plan: "public"` in `web/src/lib/localValue.tsx`). No key ships in the frontend or this repo.

| Endpoint | What it's for | Cache |
|---|---|---|
| `GET https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd,ngn,zar,eur,gbp,inr,php,pkr,bdt,idr,myr,brl,mxn,cad,aud&include_24hr_change=true&include_last_updated_at=true` | One call prices SOL in **15 local currencies** plus each currency's 24h change. Every fiat amount in the app comes from it (`1 USD in NGN = SOL in NGN / SOL in USD`). | 60 s |
| `GET https://api.coingecko.com/api/v3/coins/solana/market_chart?vs_currency=usd&days=1` | The **24h SOL sparkline** on the give screen (low / now / high in your currency). | 10 min |

**Added 7 Dec (Long Tail v2), CoinGecko on-chain endpoints, network `solana`:**

| Endpoint (CoinGecko API `/api/v3/onchain/...`; keyless = GeckoTerminal public API `/api/v2/...`) | What it's for |
|---|---|
| `GET /networks/solana/tokens/multi/{mints}` | One call prices every token in the giver's wallet: symbol, decimals, `price_usd`, `total_reserve_in_usd`. The picker shows each balance in naira. |
| `GET /networks/solana/tokens/{mint}/info` | Safety: `mint_authority`, `freeze_authority`, `is_honeypot`, `holders` (top-10 share). |
| `GET /networks/solana/tokens/{mint}/pools` | Liquidity: the top pools' `reserve_in_usd`. |
| `GET /networks/solana/pools/{pool}/ohlcv/minute?before_timestamp=…` | Worker: a token's price at the gift's block time (tokens without a CoinGecko id). |
| `GET /simple/networks/solana/token_price/{mint}` | Worker: spot token price for gifts under 5 minutes old (last resort). |
| `GET /coins/{id}/market_chart/range` (SOL in USD and NGN, and tokens with a CoinGecko id) | Worker: the gift receipt, valued at the transaction's block time. |

- **Naira-first wishes.** A wish is saved in the receiver's currency (`goalCurrency: "ngn"`, `goalAmount: 120000`) with the CoinGecko rate at posting (`goalFxPerUsd`) and its USD value (`neededCents`). Progress is counted in naira ("₦86.4K of ₦120K · asked in NGN"); a viewer in rand sees it converted live ("≈ R1,107 of R1,538 in ZAR"). The Worker values each gift in naira at its block-time rate (`raisedGoal`), and a naira wish is funded when the naira raised reaches the naira asked. Old USD wishes read exactly as before.
- **Pay with any Solana token.** The give screen has *Pay with*: SOL or any SPL token in the wallet (USDC, USDT, BONK, JUP…). The amount is still typed in naira and converted at the token's CoinGecko price. Before a token can be used, a **safety check** runs (`shared/onchain.ts → checkTokenSafety`, same code in the app and the Worker):
  - no CoinGecko price → blocked: *"This token can't be safely valued…"*
  - liquidity (top 5 pools) under **$10,000** → blocked
  - an active **freeze authority** → blocked (read from the mint account on Solana itself, falling back to CoinGecko's token info). Exception: USDC (Circle) and USDT (Tether), regulated stablecoins whose issuers keep a freeze authority, are allowed with a visible note.
  - flagged honeypot, or a Token-2022 mint → blocked
  - mint authority still active, or top-10 holders over 50% → explained as a note, not blocked
- **No swap: the token is sent directly.** Grantly does **not** use Jupiter. Signing a swap with an in-browser key on mainnet, and verifying swap output in the Worker, was too risky to finish safely in this window, so a token gift is a `transferChecked` straight to the receiver's associated token account (created idempotently, paid by the giver; the one-time cost is shown in naira). There is no slippage to show because nothing is swapped.
- **Gift receipts.** The Worker prices each gift at the transaction's **block time** (CoinGecko `market_chart/range`, or the deepest pool's minute candle) and saves a receipt with the gift: value in **NGN and USD**, the token or SOL price then, the $1→₦ rate then, and the sources. The after-gift screen shows it; before verification it shows an estimate, labelled as one.
- **Attribution.** Header tagline *"Grantly · Powered by CoinGecko API"* (linked to coingecko.com/en/api with a referral UTM); *"Price data by CoinGecko"* next to prices; *"On-chain data provided by GeckoTerminal"* wherever token prices, liquidity or safety show. No partnership or endorsement is claimed; a unit test checks for it.

What people see (Local Value, 3 Dec):
- **Local currency everywhere prices show.** The currency is guessed from the device time zone and language (Africa/Lagos → **naira**), and a one-tap picker switches between the 15 currencies (each shows `$1 ≈ ₦…`). The choice is saved on the device.
- **Give in naira.** Presets (₦1,500 / ₦5,000 / ₦10,000 / ₦25,000) or a custom amount are converted to SOL at the live price. Before signing, the giver sees the naira amount, the USD value, how much of the remaining need it covers, and the exact SOL sent.
- **Ask in naira.** Receivers can price a wish in their own currency. It is saved in USD at today's CoinGecko rate, and the rate is shown.
- **24h trend.** A small SOL chart with CoinGecko's own 24h change for the chosen currency. When SOL moved **7% or more** in a day, the app shows one short warning: "Volatile today · gift value may shift".

Reliability (`web/src/lib/market.ts`, `web/src/lib/price.ts`):
- One shared client: concurrent callers share one in-flight request; data is cached in memory and `localStorage` (price 60 s, chart 10 min); the app-wide provider refreshes every 60 s.
- **HTTP 429** → back off (`Retry-After`, else 60 s doubling up to 10 min).
- If a refresh fails, the **last known price** is served and labelled "CoinGecko (last known)".
- If there is no CoinGecko data at all, local amounts are hidden, a banner explains that amounts show in US dollars, with a **Retry** button. The SOL/USD price used for sending then comes from Binance's public ticker, then Jupiter, and the price line credits that source instead (CoinGecko is never credited for data it didn't provide).
- The chart is optional: giving never depends on it.

Code: `shared/localMoney.ts` (currencies, endpoint paths, parsing, conversion, trend math; copied to `web/src/shared/` at build), `web/src/lib/market.ts` (client, cache, back-off), `web/src/lib/localValue.tsx` (app-wide provider), `web/src/lib/price.ts` (SOL/USD with fallbacks), `web/src/components/LocalValue.tsx` (picker, chart, attribution).

## How Solana is used

- **Non-custodial in-browser wallets.** Each account gets a 12-word phrase generated in the browser (path `m/44'/501'/0'/0'`, Phantom/Solflare compatible). It is encrypted on the device (PBKDF2-SHA256 600k iterations → AES-256-GCM). Firestore stores only the ciphertext and the public address; the app never sees keys.
- **Native SOL transfers.** Gifts and withdrawals are `SystemProgram.transfer` transactions signed in the browser and sent directly to Solana.
- **Safety checks before sending.** Fee of **5,000 lamports**; the sender keeps the fee plus the **rent-exempt minimum** (live from `getMinimumBalanceForRentExemption`), and a brand-new recipient must receive at least that minimum. Min gift $1, max $1,000.
- **Public RPC failover, no keys.** `https://solana-rpc.publicnode.com` → `https://api.mainnet-beta.solana.com` → `https://solana.leorpc.com` (free tier). It moves on after network errors, 403/429/5xx or provider errors, but a real answer (e.g. insufficient funds) reaches the user unchanged (`web/src/lib/rpcFailover.ts`).
- **Top-ups** via the wallet address and a Solana Pay QR code.
- **SPL token gifts (7 Dec).** Tokens in the wallet are read with `getParsedTokenAccountsByOwner`; a mint's program and authorities with `getParsedAccountInfo`. A token gift is one transaction: `CreateIdempotent` on the Associated Token Account program for the receiver, then SPL Token `transferChecked` (instructions built by hand in `web/src/lib/tokens.ts`, no extra dependency). The giver's SOL covers the fee, the receiver's one-time token account rent if needed, and keeps the rent-exempt reserve (`planTokenTransfer`).
- **On-chain gift verification.** `worker/` is a Cloudflare Worker (live at `https://grantly-verifier.grantly-app.workers.dev`) that checks each gift with `getTransaction` at `finalized` commitment (right cluster, right sender and receiver, not reused). Since 7 Dec it also accepts SPL token gifts: a top-level classic SPL `transferChecked` signed by the giver, from a token account the giver owns into one the receiver owns (ownership read from the transaction's own token balances), one mint per gift, never mixed with SOL; it then re-runs the token safety check server-side before it counts toward wish totals, ranks and leaderboards. Only the Worker can write those (Firestore rules), using a least-privilege service account (Cloud Datastore User).

## Setup

Requirements: Node 20+. No API keys: CoinGecko's public API and the Solana RPCs are keyless.

**Quick run against the live project** (what judges need): see *Judges: try it* above. `npm run demo` builds with `web/.env.production`, which holds only the live project's public Firebase web config (not secrets; access is enforced by Firestore rules and Auth).

**Your own Firebase project** (free Spark plan: Auth email/password + Firestore + Hosting):

```bash
npm run install:all                      # installs web/, worker/, rules-tests/
cp web/.env.example web/.env.local       # fill in your Firebase web config (placeholders only in the example)
npm --prefix web run dev                 # http://localhost:5173
```

Set `VITE_SOLANA_CLUSTER=devnet` in `web/.env.local` to test with free devnet SOL (faucet.solana.com).

Checks: `npm run check` (lint, typecheck, 47 web + 18 worker unit tests, build) and `npm run test:rules` (Firestore rules, needs Java 11+). One web test audits every screen that shows CoinGecko-derived values for the "Price data by CoinGecko" credit.

Deploy:
```bash
npm install -g firebase-tools && firebase login
npm run deploy:hosting                   # builds web/, deploys Hosting only
npm run deploy:rules                     # Firestore rules + indexes (separate on purpose)
npm run deploy:worker                    # gift verifier, see worker/README.md
```

Deploy order for the 7 Dec changes: **rules first** (new optional wish fields), **then the Worker** (accepts token gifts, NGN receipts), **then Hosting**. If Hosting goes first, new wishes fall back to the old USD format and token gifts can't be recorded yet (they still arrive on-chain and stay pending on the giver's device).

More: [ARCHITECTURE.md](ARCHITECTURE.md) · [SECURITY.md](SECURITY.md) · [worker/README.md](worker/README.md)

## What was built from 1 Dec 2026

- **2 Dec:** Grantly's base app: non-custodial wallets, wishes, giving in SOL, the gift-verifier Worker, ranks and badges.
- **3 Dec, Local Value (the CoinGecko feature):** every amount in the viewer's own currency (15 currencies from one `/simple/price` call), giving and asking in naira, the 24h SOL chart (`/market_chart`), caching / 429 back-off / last-known price, and the "Price data by CoinGecko" credit on every screen that shows those values. Then the move to Solana mainnet with keyless RPC failover.
- **3 Dec, gift recording live:** the verifier Worker deployed to Cloudflare with its own least-privilege service account, and the app wired to it.
- **7 Dec, Long Tail v2 (CoinGecko at the core of giving):** naira-first wishes, pay with any Solana token (CoinGecko on-chain price, pools, token info + the safety check, direct SPL transfer), Worker verification of SPL gifts, block-time gift receipts in NGN and USD, the "Powered by CoinGecko API" header and GeckoTerminal credits, a keyed `/v1/onchain` Worker proxy with automatic fallback to the public API, 19 new web tests and 10 new worker tests, and the screenshots above. Built locally; see the deploy order below.
- **3 Dec, newcomer polish:** the plain-language give summary and fee in local money, tap-to-open explainers, clear price/network error states with Retry, and the attribution audit test.

## Price data by CoinGecko

Header: *Grantly · Powered by [CoinGecko API](https://www.coingecko.com/en/api?utm_source=grantly&utm_medium=referral)*. On-chain data provided by [GeckoTerminal](https://www.geckoterminal.com?utm_source=grantly&utm_medium=referral).

Price data by [CoinGecko](https://www.coingecko.com?utm_source=grantly&utm_medium=referral). The app shows the same linked "Price data by CoinGecko" credit (per CoinGecko's [attribution guide](https://brand.coingecko.com/resources/attribution-guide)) next to the values it powers: the home feed, wish pages, profiles with wishes, the give screen, the after-gift screen, the wallet, the currency picker and the new-wish form.
