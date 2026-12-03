/**
 * Client-side encryption of the recovery phrase. Pure WebCrypto (works in browsers and Node 20).
 * Key = PBKDF2-SHA256(password, random 16-byte salt, 600k iterations) -> AES-256-GCM.
 * The additional authenticated data binds the ciphertext to the user id and wallet address, so a
 * blob copied onto another account or address fails to decrypt. Only this blob ever leaves the device.
 */

export interface KeystoreBlob {
  v: 1;
  kdf: "pbkdf2-sha256";
  iterations: number;
  salt: string; // base64
  iv: string; // base64
  ct: string; // base64 (ciphertext + GCM tag)
}

export const PBKDF2_ITERATIONS = 600_000;

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function rand(n: number): Uint8Array<ArrayBuffer> {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return a;
}
function aad(uid: string, address: string): Uint8Array<ArrayBuffer> {
  return enc.encode(`grantly-wallet-v1|${uid}|${address}`);
}

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptPhrase(phrase: string, password: string, uid: string, address: string, iterations = PBKDF2_ITERATIONS): Promise<KeystoreBlob> {
  if (password.length < 8) throw new Error("Password must be at least 8 characters.");
  const salt = rand(16);
  const iv = rand(12);
  const key = await deriveKey(password, salt, iterations);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(uid, address) }, key, enc.encode(phrase)));
  return { v: 1, kdf: "pbkdf2-sha256", iterations, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
}

export class WrongPasswordError extends Error {
  constructor() {
    super("That password does not unlock this wallet.");
  }
}

export async function decryptPhrase(blob: KeystoreBlob, password: string, uid: string, address: string): Promise<string> {
  if (blob.v !== 1 || blob.kdf !== "pbkdf2-sha256") throw new Error("Unsupported wallet format.");
  const key = await deriveKey(password, unb64(blob.salt), blob.iterations);
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(blob.iv), additionalData: aad(uid, address) }, key, unb64(blob.ct));
    return dec.decode(pt);
  } catch {
    throw new WrongPasswordError();
  }
}
