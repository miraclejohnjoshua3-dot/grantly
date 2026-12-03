# Grantly · Wishes, granted.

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

| Landing | Feed in naira | Give in naira + 24h chart | Wish priced in naira |
|---|---|---|---|
| ![Landing](docs/screenshots/0-landing-dark.png) | ![Feed priced in naira](docs/screenshots/1-feed-local-currency.png) | ![Give sheet in naira with 24h SOL chart](docs/screenshots/2-give-in-naira-with-trend.png) | ![Receiver prices a wish in naira](docs/screenshots/3-wish-priced-in-naira.png) |

## How the CoinGecko API is used

Grantly uses CoinGecko's **free public API**, called **straight from the browser with no API key** (`plan: "public"` in `web/src/lib/localValue.tsx`). No key ships in the frontend or this repo.

| Endpoint | What it's for | Cache |
|---|---|---|
| `GET https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd,ngn,zar,eur,gbp,inr,php,pkr,bdt,idr,myr,brl,mxn,cad,aud&include_24hr_change=true&include_last_updated_at=true` | One call prices SOL in **15 local currencies** plus each currency's 24h change. Every fiat amount in the app comes from it (`1 USD in NGN = SOL in NGN / SOL in USD`). | 60 s |
| `GET https://api.coingecko.com/api/v3/coins/solana/market_chart?vs_currency=usd&days=1` | The **24h SOL sparkline** on the give screen (low / now / high in your currency). | 10 min |

What people see:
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
- **On-chain gift verification.** `worker/` is a Cloudflare Worker (live at `https://grantly-verifier.grantly-app.workers.dev`) that checks each gift with `getTransaction` at `finalized` commitment (right cluster, right sender and receiver, not reused) before it counts toward wish totals, ranks and leaderboards. Only the Worker can write those (Firestore rules), using a least-privilege service account (Cloud Datastore User).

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

Checks: `npm run check` (lint, typecheck, 28 web + 8 worker unit tests, build) and `npm run test:rules` (Firestore rules, needs Java 11+). One web test audits every screen that shows CoinGecko-derived values for the "Price data by CoinGecko" credit.

Deploy:
```bash
npm install -g firebase-tools && firebase login
npm run deploy:hosting                   # builds web/, deploys Hosting only
npm run deploy:rules                     # Firestore rules + indexes (separate on purpose)
npm run deploy:worker                    # gift verifier, see worker/README.md
```

More: [ARCHITECTURE.md](ARCHITECTURE.md) · [SECURITY.md](SECURITY.md) · [worker/README.md](worker/README.md)

## What was built from 1 Dec 2026

- **2 Dec:** Grantly's base app: non-custodial wallets, wishes, giving in SOL, the gift-verifier Worker, ranks and badges.
- **3 Dec, Local Value (the CoinGecko feature):** every amount in the viewer's own currency (15 currencies from one `/simple/price` call), giving and asking in naira, the 24h SOL chart (`/market_chart`), caching / 429 back-off / last-known price, and the "Price data by CoinGecko" credit on every screen that shows those values. Then the move to Solana mainnet with keyless RPC failover.
- **3 Dec, gift recording live:** the verifier Worker deployed to Cloudflare with its own least-privilege service account, and the app wired to it.
- **3 Dec, newcomer polish:** the plain-language give summary and fee in local money, tap-to-open explainers, clear price/network error states with Retry, and the attribution audit test.

## Price data by CoinGecko

Price data by [CoinGecko](https://www.coingecko.com?utm_source=grantly&utm_medium=referral). The app shows the same linked "Price data by CoinGecko" credit (per CoinGecko's [attribution guide](https://brand.coingecko.com/resources/attribution-guide)) next to the values it powers: the home feed, wish pages, profiles with wishes, the give screen, the after-gift screen, the wallet, the currency picker and the new-wish form.
