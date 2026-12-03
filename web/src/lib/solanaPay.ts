/** Solana Pay transfer-request URI (https://docs.solanapay.com/spec). Pure, unit-tested. */
import { formatSol } from "../shared/solMath";

export function solanaPayUri(recipient: string, opts: { lamports?: bigint; label?: string; message?: string } = {}): string {
  const q: string[] = [];
  if (opts.lamports !== undefined && opts.lamports > 0n) {
    // Spec: decimal amount in SOL, no scientific notation, no trailing zeros required.
    q.push(`amount=${formatSol(opts.lamports, 9).replace(/\.?0+$/, "")}`);
  }
  if (opts.label) q.push(`label=${encodeURIComponent(opts.label)}`);
  if (opts.message) q.push(`message=${encodeURIComponent(opts.message)}`);
  return `solana:${recipient}${q.length ? `?${q.join("&")}` : ""}`;
}
