/** Solana JSON-RPC + on-chain verification of a native SOL gift. Pure logic is separate from I/O for tests. */
import type { ClusterKey } from "./shared/appConfig";
import type { FetchLike } from "./jwt";
import { TOKEN_PROGRAM } from "./shared/onchain";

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
export interface TokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  programId?: string;
  uiTokenAmount?: { amount?: string; decimals?: number };
}

export interface ParsedIx {
  programId?: string;
  program?: string;
  parsed?: {
    type?: string;
    info?: {
      source?: string;
      destination?: string;
      lamports?: number | string;
      authority?: string;
      mint?: string;
      tokenAmount?: { amount?: string; decimals?: number };
    };
  };
}

export interface ParsedTx {
  slot: number;
  blockTime: number | null;
  meta: { err: unknown; preTokenBalances?: TokenBalance[]; postTokenBalances?: TokenBalance[] } | null;
  transaction: {
    signatures: string[];
    message: { accountKeys?: (string | { pubkey: string })[]; instructions: ParsedIx[] };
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

export type SplVerifyResult =
  | { ok: true; mint: string; units: bigint; decimals: number; blockTime: number; slot: number }
  | { ok: false; pending?: boolean; code: string; reason: string };

/**
 * SPL token gift (added 2026-12-07): a successful finalized transaction whose top-level classic SPL Token
 * `transferChecked` instructions move ONE mint from a token account owned by `from` (signed by `from`) into a
 * token account owned by `to`. Ownership is read from the transaction's own post token balances, so the
 * receiver must really own the destination account (usually their associated token account).
 */
export function checkSplTransfer(tx: ParsedTx | null, expect: { signature: string; from: string; to: string }): SplVerifyResult {
  if (!tx) return { ok: false, pending: true, code: "not-finalized", reason: "Transaction not found or not finalized yet." };
  if (tx.transaction.signatures[0] !== expect.signature) return { ok: false, code: "signature-mismatch", reason: "Signature mismatch." };
  if (tx.meta?.err) return { ok: false, code: "failed-tx", reason: "That transaction failed on-chain, so nothing moved." };
  if (!tx.blockTime) return { ok: false, pending: true, code: "no-block-time", reason: "Block time not available yet." };
  const keys = (tx.transaction.message.accountKeys ?? []).map((k) => (typeof k === "string" ? k : k.pubkey));
  const owners = new Map<string, { owner?: string; mint: string; programId?: string }>();
  for (const b of [...(tx.meta?.preTokenBalances ?? []), ...(tx.meta?.postTokenBalances ?? [])]) {
    const key = keys[b.accountIndex];
    if (key) owners.set(key, { owner: b.owner, mint: b.mint, programId: b.programId });
  }
  let units = 0n;
  let mint: string | null = null;
  let decimals: number | null = null;
  for (const ix of tx.transaction.message.instructions) {
    if (ix.programId !== TOKEN_PROGRAM) continue; // trust the program id only; Token-2022 is not accepted yet
    const info = ix.parsed?.info;
    if (!info) continue;
    if (ix.parsed?.type === "transfer") continue; // unchecked transfers carry no mint: never counted
    if (ix.parsed?.type !== "transferChecked" || !info.mint || !info.source || !info.destination) continue;
    const src = owners.get(info.source);
    const dst = owners.get(info.destination);
    if (info.authority !== expect.from || src?.owner !== expect.from || dst?.owner !== expect.to) continue;
    if (src.mint !== info.mint || dst.mint !== info.mint) continue;
    if (mint && mint !== info.mint) return { ok: false, code: "mixed-tokens", reason: "A gift can only send one kind of token." };
    mint = info.mint;
    decimals = Number(info.tokenAmount?.decimals ?? NaN);
    units += BigInt(info.tokenAmount?.amount ?? "0");
  }
  if (!mint || units <= 0n || decimals === null || !Number.isInteger(decimals)) {
    return { ok: false, code: "no-matching-transfer", reason: "This transaction is not a token transfer from your registered wallet to this wish's owner." };
  }
  return { ok: true, mint, units, decimals, blockTime: tx.blockTime, slot: tx.slot };
}

export type GiftAssetResult =
  | { ok: true; kind: "sol"; lamports: bigint; blockTime: number; slot: number }
  | { ok: true; kind: "spl"; mint: string; units: bigint; decimals: number; blockTime: number; slot: number }
  | { ok: false; pending?: boolean; code: string; reason: string };

/** SOL first (unchanged rules), then SPL. A transaction that moves both to the receiver is refused. */
export function checkGiftTx(tx: ParsedTx | null, expect: { signature: string; from: string; to: string }): GiftAssetResult {
  const sol = checkTransfer(tx, expect);
  const spl = checkSplTransfer(tx, expect);
  if (sol.ok && spl.ok) return { ok: false, code: "mixed-assets", reason: "A gift can only send one asset: SOL or one token." };
  if (sol.ok) return { ok: true, kind: "sol", lamports: sol.lamports, blockTime: sol.blockTime, slot: sol.slot };
  if (spl.ok) return { ok: true, kind: "spl", mint: spl.mint, units: spl.units, decimals: spl.decimals, blockTime: spl.blockTime, slot: spl.slot };
  if (!spl.ok && spl.code === "mixed-tokens") return spl;
  return { ...sol, reason: sol.code === "no-matching-transfer" ? "This transaction is not a SOL or token transfer from your registered wallet to this wish's owner." : sol.reason };
}

/** Full on-chain check: the RPC is on the expected cluster, then the finalized transaction matches. */
export async function verifyGiftTx(rpc: Rpc, cluster: ClusterKey, expect: { signature: string; from: string; to: string }): Promise<VerifyResult> {
  const r = await verifyAnyGiftTx(rpc, cluster, expect);
  if (!r.ok) return r;
  if (r.kind !== "sol") return { ok: false, code: "no-matching-transfer", reason: "This transaction is not a SOL transfer from your registered wallet to this wish's owner." };
  return { ok: true, lamports: r.lamports, blockTime: r.blockTime, slot: r.slot };
}

/** Same RPC checks, accepting a SOL gift or an SPL token gift. */
export async function verifyAnyGiftTx(rpc: Rpc, cluster: ClusterKey, expect: { signature: string; from: string; to: string }): Promise<GiftAssetResult> {
  const genesis = await rpc("getGenesisHash", []);
  if (genesis !== GENESIS[cluster]) return { ok: false, code: "wrong-cluster", reason: `The verifier's RPC is not on ${cluster}.` };
  const tx = (await rpc("getTransaction", [expect.signature, { encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 0 }])) as ParsedTx | null;
  return checkGiftTx(tx, expect);
}

export function isSignature(s: unknown): s is string {
  return typeof s === "string" && /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(s);
}

export interface MintInfo {
  program: string;
  decimals: number;
  mintAuthority: string | null;
  freezeAuthority: string | null;
}

/** Reads a mint account (jsonParsed) straight from Solana: the ground truth for authorities and program. */
export async function getMintInfo(rpc: Rpc, mint: string): Promise<MintInfo | null> {
  const r = (await rpc("getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "confirmed" }])) as {
    value?: { owner?: string; data?: { parsed?: { type?: string; info?: { decimals?: number; mintAuthority?: string | null; freezeAuthority?: string | null } } } } | null;
  } | null;
  const v = r?.value;
  const info = v?.data?.parsed?.info;
  if (!v?.owner || v.data?.parsed?.type !== "mint" || !info || typeof info.decimals !== "number") return null;
  return { program: v.owner, decimals: info.decimals, mintAuthority: info.mintAuthority ?? null, freezeAuthority: info.freezeAuthority ?? null };
}
