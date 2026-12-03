/**
 * The user's non-custodial wallet. The recovery phrase is generated and encrypted in this browser;
 * Firestore only ever stores the encrypted blob + public address (keystores/{uid}, owner-only).
 * An unlocked signing key is kept in memory for a few minutes so a giver doesn't retype the password
 * for every gift; it is wiped on sign-out, on tab close, and after UNLOCK_TTL_MS.
 */
import { doc, getDoc, serverTimestamp, updateDoc, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import { deriveFromPhrase, newPhrase, normalizePhrase } from "./derive";
import { decryptPhrase, encryptPhrase, type KeystoreBlob } from "./walletCrypto";

export interface KeystoreDoc {
  address: string;
  blob: KeystoreBlob;
  backedUp: boolean;
}

const UNLOCK_TTL_MS = 10 * 60_000;
let unlocked: { uid: string; seed: Uint8Array; until: number } | null = null;
/** Phrase created at signup, held only in memory until the backup step is done. */
let pendingBackup: { uid: string; phrase: string } | null = null;

export function lockWallet() {
  if (unlocked) unlocked.seed.fill(0);
  unlocked = null;
  pendingBackup = null;
}
if (typeof window !== "undefined") window.addEventListener("pagehide", lockWallet);

export function unlockedSeed(uid: string): Uint8Array | null {
  if (!unlocked || unlocked.uid !== uid || Date.now() > unlocked.until) return null;
  return unlocked.seed;
}

export async function readKeystore(uid: string): Promise<KeystoreDoc | null> {
  const s = await getDoc(doc(db, "keystores", uid));
  return s.exists() ? (s.data() as KeystoreDoc) : null;
}

/** Generate a new wallet locally and encrypt it with the account password. */
export async function createWallet(uid: string, password: string) {
  const phrase = newPhrase();
  const { address } = deriveFromPhrase(phrase);
  const blob = await encryptPhrase(phrase, password, uid, address);
  pendingBackup = { uid, phrase };
  return { address, blob };
}

export function takePendingBackup(uid: string): string | null {
  return pendingBackup?.uid === uid ? pendingBackup.phrase : null;
}

/** Writes profile + keystore + private email in one batch (rules validate every field). */
export async function saveNewAccount(
  uid: string,
  p: { fullName: string; role: "giver" | "receiver"; email: string | null },
  w: { address: string; blob: KeystoreBlob },
) {
  const b = writeBatch(db);
  b.set(doc(db, "users", uid), {
    fullName: p.fullName, role: p.role, address: w.address, avatarUrl: null, bio: "", publicGiving: false,
    badges: [], rank: "seed", suspended: false, createdAt: serverTimestamp(),
  });
  b.set(doc(db, "keystores", uid), { address: w.address, blob: w.blob, backedUp: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  b.set(doc(db, "userPrivate", uid), { email: p.email, createdAt: serverTimestamp() });
  await b.commit();
}

export async function markBackedUp(uid: string) {
  await updateDoc(doc(db, "keystores", uid), { backedUp: true, updatedAt: serverTimestamp() });
  pendingBackup = null;
}

async function decryptMine(uid: string, password: string): Promise<{ phrase: string; ks: KeystoreDoc }> {
  const ks = await readKeystore(uid);
  if (!ks) throw new Error("No wallet found for this account.");
  const phrase = await decryptPhrase(ks.blob, password, uid, ks.address);
  return { phrase, ks };
}

/** Decrypt locally and keep the signing key in memory for a few minutes. */
export async function unlockWallet(uid: string, password: string): Promise<Uint8Array> {
  const { phrase, ks } = await decryptMine(uid, password);
  const d = deriveFromPhrase(phrase);
  if (d.address !== ks.address) throw new Error("This wallet does not match your account address.");
  lockWallet();
  unlocked = { uid, seed: d.seed, until: Date.now() + UNLOCK_TTL_MS };
  return d.seed;
}

export async function revealPhrase(uid: string, password: string): Promise<string> {
  return (await decryptMine(uid, password)).phrase;
}

/** Re-encrypt under a new password (used by "change password"). */
export async function reencrypt(uid: string, oldPassword: string, newPassword: string): Promise<{ prev: KeystoreBlob }> {
  const { phrase, ks } = await decryptMine(uid, oldPassword);
  const blob = await encryptPhrase(phrase, newPassword, uid, ks.address);
  await updateDoc(doc(db, "keystores", uid), { blob, updatedAt: serverTimestamp() });
  return { prev: ks.blob };
}

export async function restoreBlob(uid: string, blob: KeystoreBlob) {
  await updateDoc(doc(db, "keystores", uid), { blob, updatedAt: serverTimestamp() });
}

/** After a password reset: re-lock the wallet under the current password using the recovery phrase. */
export async function restoreWithPhrase(uid: string, phrase: string, password: string, expectedAddress: string) {
  const p = normalizePhrase(phrase);
  const d = deriveFromPhrase(p);
  if (d.address !== expectedAddress) throw new Error("That recovery phrase belongs to a different wallet than this account's.");
  const blob = await encryptPhrase(p, password, uid, expectedAddress);
  await updateDoc(doc(db, "keystores", uid), { blob, backedUp: true, updatedAt: serverTimestamp() });
}
