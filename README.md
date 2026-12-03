# Grantly · Wishes, granted.

Grantly is a mobile-first giving app on Solana. **Receivers** post a specific wish (an exam fee, a broken shop freezer) with proof. **Givers** grant it in **their own local currency** (naira by default in Nigeria), and the gift is **paid in SOL** from a non-custodial wallet that lives in the giver's browser.

## Live app

**https://grantly-app.web.app**, running on **Solana mainnet**. Gifts move **real SOL**, and transfers can't be reversed.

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
- **Give in naira.** Presets (₦1,000 / ₦5,000 / ₦10,000 / ₦25,000) or a custom amount are converted to SOL at the live price. Before signing, the giver sees the naira amount, the USD value, how much of the remaining need it covers, and the exact SOL sent.
- **Ask in naira.** Receivers can price a wish in their own currency. It is saved in USD at today's CoinGecko rate, and the rate is shown.
- **24h trend.** A small SOL chart with CoinGecko's own 24h change for the chosen currency. When SOL moved **7% or more** in a day, the app shows one short warning: "Volatile today · gift value may shift".

Reliability (`web/src/lib/market.ts`, `web/src/lib/price.ts`):
- One shared client: concurrent callers share one in-flight request; data is cached in memory and `localStorage` (price 60 s, chart 10 min); the app-wide provider refreshes every 60 s.
- **HTTP 429** → back off (`Retry-After`, else 60 s doubling up to 10 min).
- If a refresh fails, the **last known price** is served and labelled "CoinGecko (last known)".
- If there is no CoinGecko data at all, local amounts are hidden and the app **falls back to USD** ("NGN rates unavailable · showing USD"). The SOL/USD price used for sending then comes from Binance's public ticker, then Jupiter.
- The chart is optional: giving never depends on it.

Code: `shared/localMoney.ts` (currencies, endpoint paths, parsing, conversion, trend math; copied to `web/src/shared/` at build), `web/src/lib/market.ts` (client, cache, back-off), `web/src/lib/localValue.tsx` (app-wide provider), `web/src/lib/price.ts` (SOL/USD with fallbacks), `web/src/components/LocalValue.tsx` (picker, chart, attribution).

## How Solana is used

- **Non-custodial in-browser wallets.** Each account gets a 12-word phrase generated in the browser (path `m/44'/501'/0'/0'`, Phantom/Solflare compatible). It is encrypted on the device (PBKDF2-SHA256 600k iterations → AES-256-GCM). Firestore stores only the ciphertext and the public address; the app never sees keys.
- **Native SOL transfers.** Gifts and withdrawals are `SystemProgram.transfer` transactions signed in the browser and sent directly to Solana.
- **Safety checks before sending.** Fee of **5,000 lamports**; the sender keeps the fee plus the **rent-exempt minimum** (live from `getMinimumBalanceForRentExemption`), and a brand-new recipient must receive at least that minimum. Min gift $1, max $1,000.
- **Public RPC failover, no keys.** `https://solana-rpc.publicnode.com` → `https://api.mainnet-beta.solana.com` → `https://solana.leorpc.com` (free tier). It moves on after network errors, 403/429/5xx or provider errors, but a real answer (e.g. insufficient funds) reaches the user unchanged (`web/src/lib/rpcFailover.ts`).
- **Top-ups** via the wallet address and a Solana Pay QR code.
- **Gift verifier (not deployed yet).** `worker/` holds a Cloudflare Worker that checks each gift on-chain (finalized, right cluster, right sender and receiver, not reused) before it counts toward wish totals, ranks and leaderboards. **It is not deployed yet**, so on the live app a gift's SOL arrives on-chain immediately (you can see it on the explorer), but it is kept as *pending* on the giver's device and wish totals don't update from it yet.

## Setup

Requirements: Node 20+, a free Firebase project (Auth email/password + Firestore + Hosting).

```bash
npm run install:all                      # installs web/, worker/, rules-tests/
cp web/.env.example web/.env.local       # fill in your Firebase web config
npm --prefix web run dev                 # http://localhost:5173
```

Set `VITE_SOLANA_CLUSTER=devnet` in `web/.env.local` to test with free devnet SOL. Production builds use `web/.env.production` (public Firebase web config only, mainnet).

Checks: `npm run check` (lint, typecheck, unit tests, build) and `npm run test:rules` (Firestore rules, needs Java 11+).

Deploy:
```bash
npm install -g firebase-tools && firebase login
npm run deploy:hosting                   # builds web/, deploys hosting + Firestore rules/indexes
npm run deploy:worker                    # optional gift verifier, see worker/README.md
```

More: [ARCHITECTURE.md](ARCHITECTURE.md) · [SECURITY.md](SECURITY.md) · [worker/README.md](worker/README.md)

## Price data by CoinGecko

Price data by [CoinGecko](https://www.coingecko.com?utm_source=grantly&utm_medium=referral). The app shows the same "Price data by CoinGecko" credit next to prices.
