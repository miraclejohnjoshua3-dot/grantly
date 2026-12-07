// Firestore security-rules tests for Grantly (Spark plan, non-custodial Solana wallets).
// Run: npm test (starts the Firestore emulator). Addresses are from the public Solana cookbook test phrase.
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, test } from "node:test";
import { addDoc, collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";

let env;
const RECEIVER = "alice", GIVER = "bob", OTHER = "carol", ADMIN = "root", NEWBIE = "dave";
const ADDR = "5vftMkHL72JaJG6ExQfGAsT2uGVHpRR7oTNUPMs68Y2N";
const ADDR2 = "GcXbfQ5yY3uxCyBNDPBbR5FjumHf89E7YHXuULfGDBBv";
const blob = { v: 1, kdf: "pbkdf2-sha256", iterations: 600000, salt: "c2FsdHNhbHRzYWx0c2FsdA==", iv: "aXZpdml2aXZpdml2", ct: "Y2lwaGVydGV4dGNpcGhlcnRleHRjaXBoZXJ0ZXh0Y2lwaGVydGV4dA==" };
const tinyJpeg = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8U";

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-grantly",
    firestore: { rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
after(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const user = (role, address) => ({ fullName: `${role} user`, role, address, avatarUrl: null, bio: "", publicGiving: false, badges: [], rank: "seed", suspended: false });
    await setDoc(doc(db, "users", RECEIVER), user("receiver", ADDR2));
    await setDoc(doc(db, "users", GIVER), user("giver", ADDR));
    await setDoc(doc(db, "users", OTHER), user("giver", ADDR));
    await setDoc(doc(db, "admins", ADMIN), { note: "set in console" });
    await setDoc(doc(db, "users", ADMIN), user("giver", ADDR));
    await setDoc(doc(db, "keystores", GIVER), { address: ADDR, blob, backedUp: false, createdAt: new Date(), updatedAt: new Date() });
    await setDoc(doc(db, "userPrivate", GIVER), { email: "bob@example.com" });
    await setDoc(doc(db, "gifts", "sig1"), { giverUid: GIVER, receiverUid: RECEIVER, cents: 1000, createdAt: new Date() });
    await setDoc(doc(db, "giverStats", GIVER), { totalGivenCents: 1000 });
    await setDoc(doc(db, "leaderboards", "week"), { byAmount: [] });
    await setDoc(doc(db, "posts", "p1"), { ...basePost(RECEIVER), createdAt: new Date() });
    await setDoc(doc(db, "posts", "hiddenPost"), { ...basePost(RECEIVER), hidden: true, createdAt: new Date() });
    await setDoc(doc(db, "users", GIVER, "notifications", "n1"), { title: "hi", body: "x", read: false });
  });
});

function basePost(uid) {
  return { authorId: uid, authorName: "receiver user", authorAvatar: null, text: "I need help with school fees this term.", imageUrls: [], neededCents: 5000, raisedCents: 0, giverCount: 0, thankYouNote: null, status: "open", hidden: false, flagged: false };
}
const as = (uid, claims = {}) => env.authenticatedContext(uid, claims).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const admin = () => as(ADMIN);

describe("encrypted keystores (non-custodial wallets)", () => {
  test("only the owner can read; other users and admins never can", async () => {
    await assertSucceeds(getDoc(doc(as(GIVER), "keystores", GIVER)));
    await assertFails(getDoc(doc(as(OTHER), "keystores", GIVER)));
    await assertFails(getDoc(doc(admin(), "keystores", GIVER)));
    await assertFails(getDoc(doc(anon(), "keystores", GIVER)));
  });
  test("signup: profile + keystore + private email in one batch, address must match the keystore", async () => {
    const db = as(NEWBIE, { email: "dave@example.com" });
    const b = writeBatch(db);
    b.set(doc(db, "users", NEWBIE), { fullName: "Dave New", role: "giver", address: ADDR2, avatarUrl: null, bio: "", publicGiving: false, badges: [], rank: "seed", suspended: false, createdAt: serverTimestamp() });
    b.set(doc(db, "keystores", NEWBIE), { address: ADDR2, blob, backedUp: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    b.set(doc(db, "userPrivate", NEWBIE), { email: "dave@example.com", createdAt: serverTimestamp() });
    await assertSucceeds(b.commit());
  });
  test("signup cannot grant itself badges/rank, a mismatched address or plaintext secrets", async () => {
    const db = as(NEWBIE, { email: "dave@example.com" });
    const attempt = async (userPatch, ksPatch = {}) => {
      const b = writeBatch(db);
      b.set(doc(db, "users", NEWBIE), { fullName: "Dave New", role: "giver", address: ADDR2, avatarUrl: null, bio: "", publicGiving: false, badges: [], rank: "seed", suspended: false, createdAt: serverTimestamp(), ...userPatch });
      b.set(doc(db, "keystores", NEWBIE), { address: ADDR2, blob, backedUp: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...ksPatch });
      return b.commit();
    };
    await assertFails(attempt({ badges: ["first-gift"] }));
    await assertFails(attempt({ rank: "legend" }));
    await assertFails(attempt({ role: "admin" }));
    await assertFails(attempt({ address: "0x9858EfFD232B4033E47d90003D41EC34EcaEda94" }));
    await assertFails(attempt({}, { address: ADDR }), "profile address must equal keystore address");
    await assertFails(attempt({}, { mnemonic: "neither lonely flavor argue grass remind eye tag avocado spot unusual intact" }));
    await assertFails(attempt({}, { blob: { ...blob, iterations: 1000 } }), "weak KDF rejected");
    await assertFails(setDoc(doc(as(OTHER), "keystores", NEWBIE), { address: ADDR2, blob, backedUp: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  });
  test("owner can re-encrypt and mark backed up, but never change the address", async () => {
    const db = as(GIVER);
    await assertSucceeds(updateDoc(doc(db, "keystores", GIVER), { blob: { ...blob, ct: blob.ct + "QQ==" }, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db, "keystores", GIVER), { backedUp: true, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "keystores", GIVER), { address: ADDR2, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as(OTHER), "keystores", GIVER), { backedUp: true, updatedAt: serverTimestamp() }));
  });
  test("userPrivate email: owner and admin read; email must be the token's", async () => {
    await assertSucceeds(getDoc(doc(as(GIVER), "userPrivate", GIVER)));
    await assertSucceeds(getDoc(doc(admin(), "userPrivate", GIVER)));
    await assertFails(getDoc(doc(as(OTHER), "userPrivate", GIVER)));
    await assertFails(setDoc(doc(as(NEWBIE, { email: "dave@example.com" }), "userPrivate", NEWBIE), { email: "someone@else.com", createdAt: serverTimestamp() }));
  });
});

describe("verified gifts and totals are Worker-only", () => {
  test("clients cannot write gifts, stats, leaderboards, periods or notifications", async () => {
    const db = as(GIVER);
    await assertFails(setDoc(doc(db, "gifts", "fake"), { giverUid: GIVER, receiverUid: RECEIVER, cents: 999999 }));
    await assertFails(updateDoc(doc(db, "giverStats", GIVER), { totalGivenCents: 99999999 }));
    await assertFails(setDoc(doc(db, "leaderboards", "week"), { byAmount: [{ name: "me" }] }));
    await assertFails(setDoc(doc(db, "periods", "w_2026-W49", "givers", GIVER), { cents: 1 }));
    await assertFails(setDoc(doc(db, "posts", "p1", "gives", "x"), { cents: 1 }));
    await assertFails(addDoc(collection(db, "users", RECEIVER, "notifications"), { title: "x", read: false }));
  });
  test("a gift is visible to its giver, its receiver and admins only", async () => {
    await assertSucceeds(getDoc(doc(as(GIVER), "gifts", "sig1")));
    await assertSucceeds(getDoc(doc(as(RECEIVER), "gifts", "sig1")));
    await assertSucceeds(getDoc(doc(admin(), "gifts", "sig1")));
    await assertFails(getDoc(doc(as(OTHER), "gifts", "sig1")));
    await assertSucceeds(getDocs(query(collection(as(GIVER), "gifts"), where("giverUid", "==", GIVER), orderBy("createdAt", "desc"), limit(5))));
    await assertFails(getDocs(query(collection(as(GIVER), "gifts"), limit(5))));
  });
  test("leaderboards readable by signed-in users; stats by owner only", async () => {
    await assertSucceeds(getDoc(doc(as(OTHER), "leaderboards", "week")));
    await assertFails(getDoc(doc(anon(), "leaderboards", "week")));
    await assertSucceeds(getDoc(doc(as(GIVER), "giverStats", GIVER)));
    await assertFails(getDoc(doc(as(OTHER), "giverStats", GIVER)));
  });
});

describe("profiles", () => {
  test("signed-in users can read profiles; anonymous cannot", async () => {
    await assertSucceeds(getDoc(doc(as(OTHER), "users", GIVER)));
    await assertFails(getDoc(doc(anon(), "users", GIVER)));
  });
  test("owner edits name/bio/avatar/visibility; cannot touch rank, badges, role, address or suspension", async () => {
    const db = as(GIVER);
    const base = { fullName: "Bob B", bio: "hi", avatarUrl: tinyJpeg, publicGiving: true, updatedAt: serverTimestamp() };
    await assertSucceeds(updateDoc(doc(db, "users", GIVER), base));
    await assertFails(updateDoc(doc(db, "users", GIVER), { ...base, rank: "legend" }));
    await assertFails(updateDoc(doc(db, "users", GIVER), { ...base, badges: ["first-gift"] }));
    await assertFails(updateDoc(doc(db, "users", GIVER), { ...base, address: ADDR2 }));
    await assertFails(updateDoc(doc(db, "users", GIVER), { ...base, suspended: true }));
    // A suspended user cannot lift their own suspension.
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "users", GIVER), { suspended: true }));
    await assertFails(updateDoc(doc(db, "users", GIVER), { ...base, suspended: false }));
    await assertFails(updateDoc(doc(db, "users", GIVER), { ...base, avatarUrl: "https://evil.example/x.png" }));
    await assertFails(updateDoc(doc(as(OTHER), "users", GIVER), base));
  });
  test("admins (listed in admins/) can suspend; claims alone don't make an admin", async () => {
    await assertSucceeds(updateDoc(doc(admin(), "users", GIVER), { suspended: true }));
    await assertFails(updateDoc(doc(as(OTHER, { admin: true }), "users", GIVER), { suspended: true }));
    await assertFails(setDoc(doc(as(OTHER), "admins", OTHER), { x: 1 }));
    await assertSucceeds(getDoc(doc(admin(), "admins", ADMIN)));
    await assertFails(getDoc(doc(as(OTHER), "admins", ADMIN)));
  });
});

describe("wishes", () => {
  const newPost = (extra = {}) => ({ ...basePost(RECEIVER), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra });
  test("receivers can post with small JPEG photos; givers cannot post", async () => {
    await assertSucceeds(addDoc(collection(as(RECEIVER), "posts"), newPost({ imageUrls: [tinyJpeg, tinyJpeg] })));
    await assertFails(addDoc(collection(as(GIVER), "posts"), { ...newPost(), authorId: GIVER, authorName: "giver user" }));
  });
  test("naira-first wishes: the ask in NGN is saved with its rate and a matching USD value (2026-12-07)", async () => {
    const db = as(RECEIVER);
    const ngn = { goalCurrency: "ngn", goalAmount: 120000, goalFxPerUsd: 1500, raisedGoal: 0, neededCents: 8000 };
    await assertSucceeds(addDoc(collection(db, "posts"), newPost(ngn)));
    await assertFails(addDoc(collection(db, "posts"), newPost({ ...ngn, neededCents: 100 })), "USD value must match the ask");
    await assertFails(addDoc(collection(db, "posts"), newPost({ ...ngn, raisedGoal: 5000 })), "can't start with naira raised");
    await assertFails(addDoc(collection(db, "posts"), newPost({ ...ngn, goalCurrency: "xyz" })));
    await assertFails(addDoc(collection(db, "posts"), newPost({ goalCurrency: "ngn", goalAmount: 120000, neededCents: 8000 })), "all goal fields or none");
  });

  test("posts cannot start with money raised, external image links or too many photos", async () => {
    const db = as(RECEIVER);
    await assertFails(addDoc(collection(db, "posts"), newPost({ raisedCents: 5000 })));
    await assertFails(addDoc(collection(db, "posts"), newPost({ status: "funded" })));
    await assertFails(addDoc(collection(db, "posts"), newPost({ imageUrls: ["https://evil.example/a.jpg"] })));
    await assertFails(addDoc(collection(db, "posts"), newPost({ imageUrls: [tinyJpeg, tinyJpeg, tinyJpeg, tinyJpeg] })));
    await assertFails(addDoc(collection(db, "posts"), newPost({ imageUrls: ["data:image/jpeg;base64," + "A".repeat(260000)] })));
  });
  test("authors can close their wish but never change totals", async () => {
    const db = as(RECEIVER);
    await assertSucceeds(updateDoc(doc(db, "posts", "p1"), { status: "closed", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "posts", "p1"), { raisedCents: 5000, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as(GIVER), "posts", "p1"), { status: "closed", updatedAt: serverTimestamp() }));
  });
  test("hidden posts are visible to author and admins only", async () => {
    await assertFails(getDoc(doc(as(GIVER), "posts", "hiddenPost")));
    await assertSucceeds(getDoc(doc(as(RECEIVER), "posts", "hiddenPost")));
    await assertSucceeds(getDoc(doc(admin(), "posts", "hiddenPost")));
    await assertSucceeds(updateDoc(doc(admin(), "posts", "p1"), { hidden: true, flagged: true, moderationNote: "x", moderatedAt: serverTimestamp(), moderatedBy: ADMIN }));
  });
  test("only the author can add updates; anyone signed in can report", async () => {
    await assertSucceeds(addDoc(collection(as(RECEIVER), "posts", "p1", "updates"), { authorId: RECEIVER, kind: "thanks", text: "Thank you all!", createdAt: serverTimestamp() }));
    await assertFails(addDoc(collection(as(GIVER), "posts", "p1", "updates"), { authorId: GIVER, kind: "thanks", text: "fake", createdAt: serverTimestamp() }));
    await assertSucceeds(addDoc(collection(as(GIVER), "reports"), { postId: "p1", reporterId: GIVER, reason: "Looks fake", createdAt: serverTimestamp() }));
    await assertFails(getDocs(collection(as(GIVER), "reports")));
  });
  test("notifications: owner reads and marks read only", async () => {
    await assertSucceeds(updateDoc(doc(as(GIVER), "users", GIVER, "notifications", "n1"), { read: true }));
    await assertFails(updateDoc(doc(as(GIVER), "users", GIVER, "notifications", "n1"), { title: "changed" }));
    await assertFails(getDoc(doc(as(OTHER), "users", GIVER, "notifications", "n1")));
  });
});

describe("verified tick and admin-awarded badges", () => {
  test("users cannot verify themselves or give themselves awards", async () => {
    const db = as(GIVER);
    await assertFails(updateDoc(doc(db, "users", GIVER), { verified: true, verifiedBy: GIVER, verifiedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "users", GIVER), { awards: ["top-giver"], awardsUpdatedBy: GIVER }));
    await assertFails(updateDoc(doc(db, "users", OTHER), { verified: true, verifiedBy: GIVER }));
  });
  test("admins can verify, unverify and grant known awards", async () => {
    await assertSucceeds(updateDoc(doc(admin(), "users", GIVER), { verified: true, verifiedAt: serverTimestamp(), verifiedBy: ADMIN }));
    await assertSucceeds(updateDoc(doc(admin(), "users", GIVER), { awards: ["top-giver", "founding-member"], awardsUpdatedBy: ADMIN }));
    await assertSucceeds(updateDoc(doc(admin(), "users", GIVER), { verified: false, verifiedAt: serverTimestamp(), verifiedBy: ADMIN }));
  });
  test("admins cannot invent awards, spoof the verifier or touch other fields", async () => {
    await assertFails(updateDoc(doc(admin(), "users", GIVER), { awards: ["made-up"], awardsUpdatedBy: ADMIN }));
    await assertFails(updateDoc(doc(admin(), "users", GIVER), { verified: true, verifiedBy: OTHER }));
    await assertFails(updateDoc(doc(admin(), "users", GIVER), { verified: true, verifiedBy: ADMIN, rank: "legend" }));
  });
  test("signup cannot set verified or awards", async () => {
    const db = as(NEWBIE, { email: "dave@example.com" });
    const b = writeBatch(db);
    b.set(doc(db, "users", NEWBIE), { fullName: "Dave New", role: "giver", address: ADDR2, avatarUrl: null, bio: "", publicGiving: false, badges: [], rank: "seed", suspended: false, verified: true, createdAt: serverTimestamp() });
    b.set(doc(db, "keystores", NEWBIE), { address: ADDR2, blob, backedUp: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    await assertFails(b.commit());
  });
});

describe("admin notifications", () => {
  const n = (from) => ({ type: "admin", title: "Hello", body: "Welcome to the beta", link: null, read: false, createdAt: serverTimestamp(), fromAdmin: from });
  test("admins can notify a user; users cannot", async () => {
    await assertSucceeds(addDoc(collection(admin(), "users", GIVER, "notifications"), n(ADMIN)));
    await assertFails(addDoc(collection(as(OTHER), "users", GIVER, "notifications"), n(OTHER)));
    await assertFails(addDoc(collection(as(GIVER), "users", GIVER, "notifications"), n(GIVER)));
    await assertFails(addDoc(collection(admin(), "users", GIVER, "notifications"), { ...n(ADMIN), type: "gift" }));
  });
});
