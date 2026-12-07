# Grantly gift verifier (Cloudflare Worker)

This Worker verifies Solana gift transactions and records them in Firestore. It runs on the Workers **free** plan. **Live:** https://grantly-verifier.grantly-app.workers.dev (deployed 2026-12-03, service account `grantly-verifier@grantly-app.iam.gserviceaccount.com`, role Cloud Datastore User only). To deploy your own copy, these steps take about 10 minutes.

## 1. Service account (Google Cloud, free)
1. Open <https://console.cloud.google.com/iam-admin/serviceaccounts?project=grantly-app> and click **Create service account**. Name it `grantly-verifier`.
2. Role: **Cloud Datastore User** (nothing else).
3. Open the account → **Keys** → **Add key** → **JSON**. A file downloads. **Never commit or share this file.** It's git-ignored if its name contains `service-account`.

## 2. Deploy
```bash
cd worker
npm install
npx wrangler login                                      # free Cloudflare account
npx wrangler secret put GCP_SERVICE_ACCOUNT_JSON < path/to/grantly-app-service-account.json
npm run deploy                                          # prints https://grantly-verifier.<you>.workers.dev
```
Then delete the JSON file from your computer, or store it somewhere safe.

Put the printed URL into `web/.env.production`:
```
VITE_WORKER_URL=https://grantly-verifier.<you>.workers.dev
```
Rebuild and deploy the web app (`npm run deploy:hosting` from the repo root; Hosting only).

That's the whole wiring: the web app reads `VITE_WORKER_URL` at build time (`web/src/config.ts`). When it is empty, gifts still move on-chain and wait as *pending* on the giver's device for 7 days; once it is set, the give flow posts each new gift to `POST /v1/gifts`, and pending gifts are re-submitted.

### Go-live checklist
- [x] Cloudflare account (free) and `npx wrangler login`
- [x] Service-account secret set (`wrangler secret put GCP_SERVICE_ACCOUNT_JSON`), JSON file deleted locally
- [x] `npm run deploy` → `/health` answers `{"ok":true,"cluster":"mainnet-beta",...}`
- [x] `VITE_WORKER_URL` set in `web/.env.production` → `npm run deploy:hosting`
- [ ] Firestore composite indexes deployed once (`npm run deploy:rules` from the repo root, needs index-admin rights) so gift history and boards can query
- [ ] Give a small gift and confirm the wish total and Top Givers update

## 3. Check
`https://grantly-verifier.<you>.workers.dev/health` → `{"ok":true,"cluster":"mainnet-beta","project":"grantly-app"}`

## Config (`wrangler.toml` → `[vars]`)
- `SOLANA_CLUSTER`: `mainnet-beta` (the live app) or `devnet` (local testing). Must match the web app's `VITE_SOLANA_CLUSTER`.
- `SOLANA_RPC_URL`: optional dedicated RPC (recommended for launch).
- `ALLOWED_ORIGINS`: browser origins allowed by CORS. Add your custom domain here if you use one.
- Cron `7 * * * *`: hourly leaderboard rebuild so weekly and monthly boards roll over.

## API
`GET /v1/onchain/<path>`: CoinGecko on-chain proxy for the token picker. Only the allowlisted Solana paths in `shared/onchain.ts` (`tokens/multi`, `tokens/{mint}/info`, `tokens/{mint}/pools`, `simple/.../token_price`) are forwarded, cached 60 s at the edge. Uses `COINGECKO_API_KEY` (secret) when set, else GeckoTerminal's public API.

`POST /v1/gifts` with body `{ postId, signature }` (SOL or SPL token gift, detected from the transaction; token gifts must pass the safety check; the response includes `asset` and a block-time `receipt` in NGN and USD), header `Authorization: Bearer <Firebase ID token>`. Responses:
- `200` recorded (repeat calls return the same result)
- `202` not finalized yet: retry in a few seconds
- `4xx` permanent rejection, with `{ error, code }`

Local tests: `npm test` (mocked RPC, prices and Firestore). Local dev server: `npx wrangler dev` with a `.dev.vars` file containing `GCP_SERVICE_ACCOUNT_JSON=...` (git-ignored).
