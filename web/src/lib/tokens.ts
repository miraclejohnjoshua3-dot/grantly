/**
 * SPL tokens in the in-app wallet (built 2026-12-07): list them, read a mint's authorities from the chain, and
 * send a token gift straight to the receiver (no swap): create the receiver's associated token account if needed
 * (idempotent, paid by the giver), then `transferChecked`. Signed in the browser like SOL gifts.
 * No @solana/spl-token dependency: the two instructions are built by hand from their published layouts.
 */
import { ASSOCIATED_TOKEN_PROGRAM, TOKEN_ACCOUNT_RENT_FALLBACK, TOKEN_PROGRAM, TOKEN_2022_PROGRAM, transferCheckedData } from "../shared/onchain";
import { connection, loadWeb3, waitForConfirmation } from "./solana";

export interface WalletToken {
  mint: string;
  /** Raw balance in base units. */
  units: bigint;
  decimals: number;
  program: string;
}

/** Every token the wallet holds (classic SPL and Token-2022), largest raw balance first; empty accounts skipped. */
export async function listWalletTokens(owner: string): Promise<WalletToken[]> {
  const [w, c] = await Promise.all([loadWeb3(), connection()]);
  const ownerKey = new w.PublicKey(owner);
  const out = new Map<string, WalletToken>();
  for (const program of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
    const res = await c.getParsedTokenAccountsByOwner(ownerKey, { programId: new w.PublicKey(program) }, "confirmed").catch(() => null);
    for (const a of res?.value ?? []) {
      const info = (a.account.data as { parsed?: { info?: { mint?: string; tokenAmount?: { amount?: string; decimals?: number } } } }).parsed?.info;
      if (!info?.mint || !info.tokenAmount?.amount) continue;
      const units = BigInt(info.tokenAmount.amount);
      if (units === 0n) continue;
      const prev = out.get(info.mint);
      out.set(info.mint, { mint: info.mint, units: (prev?.units ?? 0n) + units, decimals: Number(info.tokenAmount.decimals ?? 0), program });
    }
  }
  return [...out.values()].sort((a, b) => (b.units > a.units ? 1 : -1));
}

/** Mint account straight from Solana: program and authorities (ground truth for the safety check). */
export async function mintOnChain(mint: string): Promise<{ program: string; decimals: number; mintAuthority: string | null; freezeAuthority: string | null } | null> {
  const [w, c] = await Promise.all([loadWeb3(), connection()]);
  const r = await c.getParsedAccountInfo(new w.PublicKey(mint), "confirmed");
  const v = r.value;
  const parsed = (v?.data as { parsed?: { type?: string; info?: { decimals?: number; mintAuthority?: string | null; freezeAuthority?: string | null } } } | undefined)?.parsed;
  if (!v || parsed?.type !== "mint" || !parsed.info) return null;
  return { program: v.owner.toBase58(), decimals: Number(parsed.info.decimals ?? 0), mintAuthority: parsed.info.mintAuthority ?? null, freezeAuthority: parsed.info.freezeAuthority ?? null };
}

export async function associatedTokenAddress(owner: string, mint: string): Promise<string> {
  const w = await loadWeb3();
  const [ata] = w.PublicKey.findProgramAddressSync(
    [new w.PublicKey(owner).toBuffer(), new w.PublicKey(TOKEN_PROGRAM).toBuffer(), new w.PublicKey(mint).toBuffer()],
    new w.PublicKey(ASSOCIATED_TOKEN_PROGRAM),
  );
  return ata.toBase58();
}

/** Does the receiver already have a token account for this mint? (If not, the giver pays its one-time rent.) */
export async function receiverHasTokenAccount(owner: string, mint: string): Promise<boolean> {
  const [w, c] = await Promise.all([loadWeb3(), connection()]);
  const ata = await associatedTokenAddress(owner, mint);
  return (await c.getAccountInfo(new w.PublicKey(ata), "confirmed")) !== null;
}

export async function tokenAccountRent(): Promise<bigint> {
  try {
    return BigInt(await (await connection()).getMinimumBalanceForRentExemption(165));
  } catch {
    return TOKEN_ACCOUNT_RENT_FALLBACK;
  }
}

/**
 * Send `units` of `mint` to `to` (owner address) and wait for confirmation. Preflight simulation runs first,
 * so a transfer the network would reject fails before anything leaves the wallet. Returns the signature.
 */
export async function sendToken(seed: Uint8Array, to: string, mint: string, units: bigint, decimals: number, onSent?: (sig: string) => void): Promise<string> {
  const [w, c] = await Promise.all([loadWeb3(), connection()]);
  const kp = w.Keypair.fromSeed(seed);
  const mintKey = new w.PublicKey(mint);
  const toKey = new w.PublicKey(to);
  const tokenProgram = new w.PublicKey(TOKEN_PROGRAM);
  const src = new w.PublicKey(await associatedTokenAddress(kp.publicKey.toBase58(), mint));
  const dst = new w.PublicKey(await associatedTokenAddress(to, mint));
  // Uint8Array is what web3.js serializes; its typings ask for Buffer.
  const asData = (u: Uint8Array) => u as unknown as NonNullable<import("@solana/web3.js").TransactionInstructionCtorFields["data"]>;
  const createAta = new w.TransactionInstruction({
    programId: new w.PublicKey(ASSOCIATED_TOKEN_PROGRAM),
    keys: [
      { pubkey: kp.publicKey, isSigner: true, isWritable: true },
      { pubkey: dst, isSigner: false, isWritable: true },
      { pubkey: toKey, isSigner: false, isWritable: false },
      { pubkey: mintKey, isSigner: false, isWritable: false },
      { pubkey: w.SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
    ],
    data: asData(Uint8Array.of(1)), // CreateIdempotent: a no-op when the account already exists
  });
  const transfer = new w.TransactionInstruction({
    programId: tokenProgram,
    keys: [
      { pubkey: src, isSigner: false, isWritable: true },
      { pubkey: mintKey, isSigner: false, isWritable: false },
      { pubkey: dst, isSigner: false, isWritable: true },
      { pubkey: kp.publicKey, isSigner: true, isWritable: false },
    ],
    data: asData(transferCheckedData(units, decimals)),
  });
  const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash("confirmed");
  const tx = new w.Transaction({ feePayer: kp.publicKey, blockhash, lastValidBlockHeight }).add(createAta, transfer);
  tx.sign(kp);
  const raw = tx.serialize();
  const sig = await c.sendRawTransaction(raw, { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
  onSent?.(sig);
  await waitForConfirmation(c, sig, lastValidBlockHeight, () => c.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => undefined));
  return sig;
}
