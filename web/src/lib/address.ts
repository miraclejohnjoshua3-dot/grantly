/** Solana address validation (pure, unit-tested). */
import { ed25519 } from "@noble/curves/ed25519";
import { base58 } from "@scure/base";

export type AddressCheck = { ok: true; address: string; onCurve: boolean } | { ok: false; reason: string };

export function checkSolAddress(input: unknown, blocked: string[] = []): AddressCheck {
  if (typeof input !== "string" || !input.trim()) return { ok: false, reason: "Enter a Solana address." };
  const s = input.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return { ok: false, reason: "That is not a Solana address. It should be 32–44 letters and numbers." };
  let bytes: Uint8Array;
  try {
    bytes = base58.decode(s);
  } catch {
    return { ok: false, reason: "That is not a valid Solana address." };
  }
  if (bytes.length !== 32) return { ok: false, reason: "That is not a valid Solana address." };
  if (blocked.includes(s)) return { ok: false, reason: "You can't send to this address." };
  if (bytes.every((b) => b === 0)) return { ok: false, reason: "You can't send to the system program address." };
  let onCurve = true;
  try {
    ed25519.ExtendedPoint.fromHex(bytes);
  } catch {
    onCurve = false;
  }
  // Off-curve addresses belong to programs (PDAs), not people. Sending SOL there is usually a mistake.
  if (!onCurve) return { ok: false, reason: "This address belongs to a program, not a wallet. Use a wallet or exchange deposit address." };
  return { ok: true, address: s, onCurve };
}
