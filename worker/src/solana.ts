/** Solana JSON-RPC + on-chain verification of a native SOL gift. Pure logic is separate from I/O for tests. */
import type { ClusterKey } from "./shared/appConfig";
import type { FetchLike } from "./jwt";

/** Genesis hashes identify the cluster (Solana's equivalent of a chain id). Verified against live RPC 2026-12-02. */
export const GENESIS: Record<ClusterKey, string> = {
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  "mainnet-beta": "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
};

export const SYSTEM_PROGRAM = "11111111111111111111111111111111";

export type Rpc = (method: string, params: unknown[]) => Promise<unknown>;

export function httpRpc(url: string, fetcher: FetchLike): Rpc {
  return async (method, params) => {
    const res = await fetcher(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    if (!res.ok) throw new Error(`RPC ${method} HTTP ${res.status}`);
    const j = (await res.json()) as { result?: unknown; error?: { message: string } };
    if (j.error) throw new Error(`RPC ${method}: ${j.error.message}`);
    return j.result;
  };
}

/** Subset of getTransaction(jsonParsed) we rely on. */
export interface ParsedTx {
  slot: number;
  blockTime: number | null;
  meta: { err: unknown } | null;
  transaction: {
    signatures: string[];
    message: { instructions: { programId?: string; program?: string; parsed?: { type?: string; info?: { source?: string; destination?: string; lamports?: number | string } } }[] };
  };
}

export type VerifyResult =
  | { ok: true; lamports: bigint; blockTime: number; slot: number }
  | { ok: false; pending?: boolean; code: string; reason: string };

/** Checks a finalized transaction: success, and top-level System transfers from `from` to `to`. */
export function checkTransfer(tx: ParsedTx | null, expect: { signature: string; from: string; to: string }): VerifyResult {
  if (!tx) return { ok: false, pending: true, code: "not-finalized", reason: "Transaction not found or not finalized yet." };
  if (tx.transaction.signatures[0] !== expect.signature) return { ok: false, code: "signature-mismatch", reason: "Signature mismatch." };
  if (tx.meta?.err) return { ok: false, code: "failed-tx", reason: "That transaction failed on-chain, so no SOL moved." };
  if (!tx.blockTime) return { ok: false, pending: true, code: "no-block-time", reason: "Block time not available yet." };
  let lamports = 0n;
  for (const ix of tx.transaction.message.instructions) {
    // Trust the program id, not the human-readable label.
    const isSystem = ix.programId ? ix.programId === SYSTEM_PROGRAM : ix.program === "system";
    const info = ix.parsed?.info;
    if (!isSystem || ix.parsed?.type !== "transfer" || !info) continue;
    if (info.source === expect.from && info.destination === expect.to) lamports += BigInt(info.lamports ?? 0);
  }
  if (lamports <= 0n) {
    return { ok: false, code: "no-matching-transfer", reason: "This transaction is not a SOL transfer from your registered wallet to this wish's owner." };
  }
  return { ok: true, lamports, blockTime: tx.blockTime, slot: tx.slot };
}

/** Full on-chain check: the RPC is on the expected cluster, then the finalized transaction matches. */
export async function verifyGiftTx(rpc: Rpc, cluster: ClusterKey, expect: { signature: string; from: string; to: string }): Promise<VerifyResult> {
  const genesis = await rpc("getGenesisHash", []);
  if (genesis !== GENESIS[cluster]) return { ok: false, code: "wrong-cluster", reason: `The verifier's RPC is not on ${cluster}.` };
  const tx = (await rpc("getTransaction", [expect.signature, { encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 0 }])) as ParsedTx | null;
  return checkTransfer(tx, expect);
}

export function isSignature(s: unknown): s is string {
  return typeof s === "string" && /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(s);
}
