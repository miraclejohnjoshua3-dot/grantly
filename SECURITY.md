# Security model

## Non-custodial by design
- **The app never holds keys or funds.** Each wallet is generated in the user's browser. The 12-word phrase is encrypted on the device (PBKDF2-SHA256 with 600,000 iterations and a random 16-byte salt, then AES-256-GCM with a random IV). The ciphertext is bound to the user id and wallet address through the additional authenticated data. Firestore stores only `{address, encrypted blob}` in `keystores/{uid}`.
- **Who can read the blob:** only its owner (Firestore rules). Admins can't, and the Worker never reads it. Even with the blob, an attacker would still need to brute-force the password through 600k PBKDF2 iterations. Weak passwords are the main remaining risk, so the minimum is 8 characters. Encourage passphrases.
- **Signing happens in the browser.** A decrypted key lives only in memory: for up to 10 minutes for gifts, and it is wiped on sign-out or tab close. Every withdrawal asks for the password again. The phrase is never sent anywhere.
- **Lost password + no backup = lost funds.** The signup backup step, the Wallet banner and the reset-password dialog all say this plainly. A Firebase password reset can't decrypt the old blob. The user restores with their recovery phrase (checked against their account address) or their old password, and the wallet is then re-locked under the new password.
- **Password change** re-encrypts the blob under the new password before Firebase's password is updated. If the Firebase update fails, the old blob is put back, so the two never drift apart.

Lower custody risk doesn't mean no risk. The main remaining risks are phishing for the phrase, malware on the user's device, and a compromised web deploy that ships malicious JavaScript. Protect the Firebase and Cloudflare accounts with 2FA, review dependency updates, and keep deploy access to one or two people.

## Gift integrity (the Worker)
- Clients **cannot** write gifts, wish totals, giver stats, ranks, badges, leaderboards or notifications (Firestore rules, tested). Only the Worker writes them, using a dedicated Google service account with only the Cloud Datastore User role (Worker live since 2026-12-03).
- The Worker records a gift only when all of these hold:
  - the caller's Firebase ID token is valid (RS256, audience/issuer = project, not expired)
  - the RPC is on the configured cluster (genesis hash)
  - the transaction is **finalized** and succeeded
  - it contains a System-program transfer from the caller's registered address to the wish owner's registered address
  - it happened after the wish was posted and within the last 7 days
  - the signature has never been recorded before (Firestore create precondition)
- USD value = the Worker's own SOL price at block time (Binance 1-minute candle, falling back to CoinGecko). Clients never supply prices.
- The service-account JSON is a **Worker secret** (`wrangler secret put`). It is never in the repo or the web bundle, and `*service-account*.json` is git-ignored. Give the account only the **Cloud Datastore User** role.
- Registered addresses are immutable after signup (rules), so a gift can't be redirected by editing a profile.

## Abuse limits
Withdrawal and gift limits in the app are **UX guards only**. A non-custodial wallet can always be used outside the app. Moderation tools (hide wish, suspend account) and community reports are the real controls. Suspended givers' gifts aren't counted.

## Mainnet status and open legal question
The live app (https://grantly-app.web.app) runs on **Solana mainnet** with real SOL; transfers can't be reversed. The gift-verifier Worker is live (since 2026-12-03): gifts are recorded in totals, ranks and leaderboards only after it verifies them on-chain.

Even non-custodial, Grantly facilitates crypto transfers between people in Nigeria and elsewhere. A written opinion from a Nigerian lawyer is still pending on whether this needs **SEC Nigeria** registration (Digital Asset rules / ARIP) or triggers **AML/CFT** duties (NFIU, CBN guidance), KYC, and tax treatment of gifts.

## Reporting
Email the maintainer privately. Don't open public issues for vulnerabilities.
