# Architecture

```
 Browser (React, web/)                                 Solana mainnet (devnet for local testing)
 ├─ wallet created + encrypted here ──── signs SOL transfers ───────▶ public RPC (failover)
 ├─ reads balances, rent; prices from CoinGecko (15 currencies + 24h chart; SOL/USD fallback Binance → Jupiter)
 │
 ├─ Firebase Auth (email/password)
 ├─ Firestore (europe-west1): profiles, keystores (ciphertext), wishes, updates, reports
 │       ▲  rules: clients can't write money data
 │       │
 └─ POST /v1/gifts {postId, signature} + ID token
         ▼
 Cloudflare Worker (worker/, live since 2026-12-03) ── getTransaction(finalized) ──▶ Solana RPC
   verifies → prices at block time → Firestore REST (service account):
   gifts/{sig}, posts totals, gives, supporters, giverStats, periods, notifications, leaderboards
   cron hourly: rebuild leaderboards
```

## Firestore collections
| Path | Written by | Read by |
|---|---|---|
| `users/{uid}` (name, role, address, avatar data URL, badges, rank) | owner (limited fields); Worker (badges, rank); admins (suspended) | signed-in users |
| `keystores/{uid}` (address + encrypted phrase) | owner | **owner only** |
| `userPrivate/{uid}` (email) | owner at signup | owner, admins |
| `admins/{uid}` | Firebase console only | self |
| `posts/{id}` (photos as ≤250 KB JPEG data URLs, max 3) | receiver; admins moderate; Worker totals | signed-in (hidden: author/admins) |
| `posts/{id}/gives/{sig}`, `/supporters/{uid}`, `/updates/{id}` | Worker / Worker / author | signed-in / self / signed-in |
| `gifts/{signature}` | Worker | giver, receiver, admins |
| `giverStats/{uid}`, `periods/**`, `leaderboards/{period}`, `system/**` | Worker | owner / none / signed-in / none |
| `users/{uid}/notifications/{id}` | Worker | owner (may mark read) |
| `reports/{id}` | any signed-in user | admins |

## Money rules (shared/solMath.ts)
- USD cents ↔ lamports at a price (rounds lamports down, cents to the nearest cent).
- Before sending, the sender keeps `fee + rent-exempt minimum`. A brand-new recipient must receive at least the rent-exempt minimum. The live value comes from RPC; on 2026-12-02 it was 650,240 lamports on mainnet and 329,600 on devnet, with 890,880 as a conservative offline fallback.
- Ranks and badges use the USD value at gift time, so later price moves don't change anyone's rank.

## Design
- Fonts are self-hosted with `@fontsource`: Inter for all UI (tabular numerals for money) and JetBrains Mono for addresses only. No Google Fonts CDN.
- Themes: dark (default) and light, both defined as CSS custom properties in `web/src/styles.css` (`:root[data-theme=...]`). One restrained green accent is used only for primary buttons, links and focus. The header toggle saves the choice in `localStorage` (`grantly-theme`); on the first visit the OS `prefers-color-scheme` decides. An inline script in `index.html` applies the theme before first paint. All text/background pairs meet WCAG AA in both themes.

## Cost estimate (small scale, e.g. ≤ 2,000 users, ≤ 500 gifts/day)
| Service | Free allowance | Expected use | Cost |
|---|---|---|---|
| Firebase Hosting (Spark) | 10 GB storage, 360 MB/day transfer | ~2 MB app, cached | $0 |
| Firebase Auth | 50k MAU (email/password) | < 2k | $0 |
| Firestore (Spark) | 50k reads, 20k writes, 20k deletes/day, 1 GiB | ~15–25 writes per gift → ~10k writes/day at 500 gifts; reads mostly feed | $0 |
| Cloudflare Workers (free) | 100k requests/day, 10 ms CPU/request | < 5k requests/day | $0 |
| Solana RPC (public / Helius free) | rate-limited / 1M credits per month | light | $0 |
| Price APIs | CoinGecko public (keyless), Binance public | ≤ 1 price call/min + 1 chart call/10 min per active user (cached) | $0 |
| Solana network fees | paid by users from their own SOL | 0.000005 SOL per transfer | $0 to Grantly |

**≈ $0/month.** The first limit you'd hit is Firestore's 20k writes/day (~800–1,000 gifts/day). Past that, moving the project to Blaze costs only cents per day at that volume. Wish photos are stored inside Firestore documents (no Storage on Spark), which keeps the 1 GiB limit comfortable for thousands of wishes.
