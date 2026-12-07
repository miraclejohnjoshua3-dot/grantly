/** Solana chain access from the browser (balances, rent, fees, sending). web3.js is loaded lazily. */
import { CLUSTER, SOLANA_RPC_URLS } from "../config";
import { BASE_FEE_LAMPORTS, RENT_EXEMPT_MIN_LAMPORTS } from "../shared/solMath";
import { failoverFetch } from "./rpcFailover";

type Web3 = typeof import("@solana/web3.js");
let web3P: Promise<Web3> | null = null;
export const loadWeb3 = () => (web3P ??= import("@solana/web3.js"));

let connP: Promise<import("@solana/web3.js").Connection> | null = null;
/**
 * One Connection; every JSON-RPC call goes to the main keyless RPC and, if it is down, rate-limited or
 * refuses the browser, the same request body is retried on the fallbacks (see rpcFailover.ts).
 * Confirmation is done by polling (no websockets), so it works on any HTTP-only public RPC.
 */
export async function connection() {
  connP ??= loadWeb3().then(
    (w) =>
      new w.Connection(SOLANA_RPC_URLS[0], {
        commitment: "confirmed",
        disableRetryOnRateLimit: true,
        fetch: failoverFetch(SOLANA_RPC_URLS, (u, i) => fetch(u, i)) as unknown as typeof fetch,
      }),
  );
  return connP;
}

export async function getLamports(address: string): Promise<bigint> {
  const [w, c] = await Promise.all([loadWeb3(), connection()]);
  return BigInt(await c.getBalance(new w.PublicKey(address), "confirmed"));
}

export async function rentExemptMin(): Promise<bigint> {
  try {
    return BigInt(await (await connection()).getMinimumBalanceForRentExemption(0));
  } catch {
    return RENT_EXEMPT_MIN_LAMPORTS;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Sign (with the 32-byte seed) and send a native SOL transfer, then poll until "confirmed".
 * Preflight simulation runs first, so a transfer the network would reject (no funds, rent) fails
 * before anything leaves the wallet. Returns the signature.
 */
export async function sendSol(seed: Uint8Array, to: string, lamports: bigint, onSent?: (sig: string) => void): Promise<string> {
  const [w, c] = await Promise.all([loadWeb3(), connection()]);
  const kp = w.Keypair.fromSeed(seed);
  const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash("confirmed");
  const tx = new w.Transaction({ feePayer: kp.publicKey, blockhash, lastValidBlockHeight }).add(
    w.SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: new w.PublicKey(to), lamports }),
  );
  tx.sign(kp);
  const raw = tx.serialize();
  const sig = await c.sendRawTransaction(raw, { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
  onSent?.(sig);
  await waitForConfirmation(c, sig, lastValidBlockHeight, () => c.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => undefined));
  return sig;
}

/** Poll getSignatureStatuses every 2 s (re-broadcasting the same signed bytes) until confirmed or the blockhash expires. */
export async function waitForConfirmation(c: import("@solana/web3.js").Connection, sig: string, lastValidBlockHeight: number, rebroadcast: () => Promise<unknown>) {
  for (let i = 0; i < 60; i++) {
    await sleep(2000);
    const st = (await c.getSignatureStatuses([sig], { searchTransactionHistory: false }).catch(() => null))?.value[0];
    if (st?.err) throw new Error("The network rejected the transfer. Nothing left your wallet.");
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return;
    if (i % 3 === 2) {
      const h = await c.getBlockHeight("confirmed").catch(() => null);
      if (h !== null && h > lastValidBlockHeight) {
        const last = (await c.getSignatureStatuses([sig], { searchTransactionHistory: true }).catch(() => null))?.value[0];
        if (last && !last.err) return;
        throw new Error("Transfer expired. Nothing was sent.");
      }
      void rebroadcast();
    }
  }
  throw new Error("Still confirming. Check the explorer before trying again.");
}

/** Where a sent transfer stands: confirmed/finalized, failed on-chain, or not seen (yet). */
export async function signatureStatus(sig: string): Promise<"confirmed" | "failed" | "unknown"> {
  const c = await connection();
  const st = (await c.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0];
  if (!st) return "unknown";
  if (st.err) return "failed";
  return st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized" ? "confirmed" : "unknown";
}

/** Network fee for a one-signature SOL transfer (asks the RPC; falls back to the 5,000-lamport base fee). */
export async function estimateFee(to?: string): Promise<bigint> {
  try {
    const [w, c] = await Promise.all([loadWeb3(), connection()]);
    const from = w.Keypair.generate().publicKey;
    const { blockhash } = await c.getLatestBlockhash("confirmed");
    const msg = new w.Transaction({ feePayer: from, recentBlockhash: blockhash })
      .add(w.SystemProgram.transfer({ fromPubkey: from, toPubkey: to ? new w.PublicKey(to) : from, lamports: 1 }))
      .compileMessage();
    const v = (await c.getFeeForMessage(msg, "confirmed")).value;
    return v === null ? BASE_FEE_LAMPORTS : BigInt(v);
  } catch {
    return BASE_FEE_LAMPORTS;
  }
}

export function explainSendError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/no record of a prior credit|insufficient funds|insufficient lamports|0x1\b/i.test(m)) return "Not enough SOL for this amount plus the fee.";
  if (/rent/i.test(m)) return "Amount would leave a wallet below Solana's minimum. Adjust it.";
  if (/blockhash|expired/i.test(m)) return "Transfer expired. Nothing was sent.";
  if (/Still confirming/i.test(m)) return m;
  if (/fetch|network|failed to get|429|403/i.test(m)) return "Can't reach Solana right now. Nothing was sent.";
  return m.length < 120 ? m : "Transfer didn't go through. Nothing was sent.";
}

/** `cluster` from config, re-exported for components. */
export { CLUSTER };
