/**
 * Recovery phrase + Phantom/Solflare-compatible key derivation (BIP39 -> SLIP-0010 ed25519,
 * path m/44'/501'/0'/0'). Pure (no network, no web3.js), so it is unit-tested against the
 * Solana cookbook vector.
 */
import { ed25519 } from "@noble/curves/ed25519";
import { hmac } from "@noble/hashes/hmac";
import { sha512 } from "@noble/hashes/sha512";
import { base58 } from "@scure/base";
import { generateMnemonic, mnemonicToSeedSync, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";
import { DERIVATION_PATH } from "../shared/appConfig";

const HARDENED = 0x80000000;

function parsePath(path: string): number[] {
  if (!/^m(\/\d+')+$/.test(path)) throw new Error("ed25519 paths must be fully hardened");
  return path.split("/").slice(1).map((p) => (parseInt(p, 10) + HARDENED) >>> 0);
}

/** SLIP-0010 ed25519 private key (32 bytes) for `path` from a BIP39 seed. */
export function slip10Ed25519(seed: Uint8Array, path = DERIVATION_PATH): Uint8Array {
  let I = hmac(sha512, new TextEncoder().encode("ed25519 seed"), seed);
  let key = I.slice(0, 32);
  let chain = I.slice(32);
  for (const index of parsePath(path)) {
    const data = new Uint8Array(37);
    data[0] = 0;
    data.set(key, 1);
    new DataView(data.buffer).setUint32(33, index, false);
    I = hmac(sha512, chain, data);
    key = I.slice(0, 32);
    chain = I.slice(32);
  }
  return key;
}

export function newPhrase(): string {
  return generateMnemonic(wordlist, 128); // 12 words
}

export function normalizePhrase(p: string): string {
  return p.trim().toLowerCase().split(/\s+/).join(" ");
}

export function isValidPhrase(p: string): boolean {
  return validateMnemonic(normalizePhrase(p), wordlist);
}

export interface DerivedKey {
  /** 32-byte ed25519 seed; web3.js Keypair.fromSeed(seed) gives the signing keypair. */
  seed: Uint8Array;
  address: string;
}

export function deriveFromPhrase(phrase: string, path = DERIVATION_PATH): DerivedKey {
  const p = normalizePhrase(phrase);
  if (!validateMnemonic(p, wordlist)) throw new Error("That recovery phrase is not valid. Check each word.");
  const seed = slip10Ed25519(mnemonicToSeedSync(p, ""), path);
  return { seed, address: base58.encode(ed25519.getPublicKey(seed)) };
}
