import { strict as assert } from "node:assert";
import { test } from "node:test";
import { ed25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import { base58 } from "@scure/base";
import { checkSolAddress } from "../src/lib/address";
import { deriveFromPhrase, isValidPhrase, newPhrase, slip10Ed25519 } from "../src/lib/derive";
import { fetchSolPrice } from "../src/lib/price";
import { solanaPayUri } from "../src/lib/solanaPay";
import { decryptPhrase, encryptPhrase, WrongPasswordError } from "../src/lib/walletCrypto";
import { formatSol, lamportsToUsdCents, parseSol, planTransfer, RENT_EXEMPT_MIN_LAMPORTS, usdCentsToLamports } from "../src/shared/solMath";

// Public test vectors only. These hold no funds and must never be used for real money.
// Solana cookbook "Restoring BIP44 format mnemonics" (m/44'/501'/0'/0'), as reproduced at
// https://yihau.github.io/solana-web3-demo/tour/create-keypair and github.com/mrtnetwork/on_chain/issues/11
const COOKBOOK_PHRASE = "neither lonely flavor argue grass remind eye tag avocado spot unusual intact";
const COOKBOOK_ADDRESS_0 = "5vftMkHL72JaJG6ExQfGAsT2uGVHpRR7oTNUPMs68Y2N";
const COOKBOOK_ADDRESS_1 = "GcXbfQ5yY3uxCyBNDPBbR5FjumHf89E7YHXuULfGDBBv";

test("derivation matches the Phantom-compatible Solana cookbook vector", () => {
  assert.equal(deriveFromPhrase(COOKBOOK_PHRASE).address, COOKBOOK_ADDRESS_0);
  assert.equal(deriveFromPhrase(COOKBOOK_PHRASE, "m/44'/501'/1'/0'").address, COOKBOOK_ADDRESS_1);
  // Same result whatever the spacing or case the user types.
  assert.equal(deriveFromPhrase(`  ${COOKBOOK_PHRASE.toUpperCase().replace(/ /g, "   ")} `).address, COOKBOOK_ADDRESS_0);
  assert.throws(() => slip10Ed25519(new Uint8Array(64), "m/44'/501'/0'/0"), /hardened/);
});

test("new phrases are valid 12-word BIP39 phrases and derive a 32-byte key", () => {
  const p = newPhrase();
  assert.equal(p.split(" ").length, 12);
  assert.ok(isValidPhrase(p));
  assert.ok(!isValidPhrase("abandon abandon abandon"));
  assert.equal(deriveFromPhrase(p).seed.length, 32);
  assert.throws(() => deriveFromPhrase("neither lonely flavor argue grass remind eye tag avocado spot unusual unusual"));
});

test("keystore encrypt/decrypt round-trip, wrong password, binding and tamper detection", async () => {
  const addr = COOKBOOK_ADDRESS_0;
  const blob = await encryptPhrase(COOKBOOK_PHRASE, "correct horse 1", "uid-1", addr, 1000);
  assert.ok(!JSON.stringify(blob).includes("neither"));
  assert.equal(await decryptPhrase(blob, "correct horse 1", "uid-1", addr), COOKBOOK_PHRASE);
  await assert.rejects(decryptPhrase(blob, "wrong password", "uid-1", addr), WrongPasswordError);
  await assert.rejects(decryptPhrase(blob, "correct horse 1", "uid-2", addr), WrongPasswordError, "bound to uid");
  await assert.rejects(decryptPhrase(blob, "correct horse 1", "uid-1", COOKBOOK_ADDRESS_1), WrongPasswordError, "bound to address");
  const ct = Buffer.from(blob.ct, "base64");
  ct[0] ^= 1;
  await assert.rejects(decryptPhrase({ ...blob, ct: ct.toString("base64") }, "correct horse 1", "uid-1", addr), WrongPasswordError, "tamper");
  const again = await encryptPhrase(COOKBOOK_PHRASE, "correct horse 1", "uid-1", addr, 1000);
  assert.notEqual(again.ct, blob.ct, "fresh salt and IV each time");
  // Password change = decrypt with old, encrypt with new.
  const rekeyed = await encryptPhrase(await decryptPhrase(blob, "correct horse 1", "uid-1", addr), "new password 2", "uid-1", addr, 1000);
  assert.equal(await decryptPhrase(rekeyed, "new password 2", "uid-1", addr), COOKBOOK_PHRASE);
  await assert.rejects(decryptPhrase(rekeyed, "correct horse 1", "uid-1", addr), WrongPasswordError);
  await assert.rejects(encryptPhrase(COOKBOOK_PHRASE, "short", "uid-1", addr, 1000));
  // Default cost is the OWASP 2023 PBKDF2-SHA256 recommendation.
  assert.equal((await encryptPhrase("x y z", "password 123", "u", addr)).iterations, 600_000);
});

test("Solana address validation", () => {
  assert.deepEqual(checkSolAddress(COOKBOOK_ADDRESS_0), { ok: true, address: COOKBOOK_ADDRESS_0, onCurve: true });
  assert.equal(checkSolAddress(`  ${COOKBOOK_ADDRESS_0} `).ok, true);
  assert.equal(checkSolAddress("").ok, false);
  assert.equal(checkSolAddress("0x9858EfFD232B4033E47d90003D41EC34EcaEda94").ok, false, "EVM address rejected");
  assert.equal(checkSolAddress("5vftMkHL72JaJG6ExQfGAsT2uGVHpRR7oTNUPMs68Y2O").ok, false, "0/O/I/l are not base58");
  assert.equal(checkSolAddress("11111111111111111111111111111111").ok, false, "system program");
  assert.equal(checkSolAddress(COOKBOOK_ADDRESS_0, [COOKBOOK_ADDRESS_0]).ok, false, "own address blocked");
  // Off-curve (program-derived) addresses are rejected: find one deterministically.
  let off: string | null = null;
  for (let i = 0; i < 64 && !off; i++) {
    const bytes = sha256(new Uint8Array([i]));
    try {
      ed25519.ExtendedPoint.fromHex(bytes);
    } catch {
      off = base58.encode(bytes);
    }
  }
  assert.ok(off);
  assert.equal(checkSolAddress(off).ok, false, "off-curve rejected");
});

test("Solana Pay URI builder", () => {
  assert.equal(solanaPayUri(COOKBOOK_ADDRESS_0), `solana:${COOKBOOK_ADDRESS_0}`);
  assert.equal(solanaPayUri(COOKBOOK_ADDRESS_0, { lamports: 1_500_000_000n }), `solana:${COOKBOOK_ADDRESS_0}?amount=1.5`);
  assert.equal(solanaPayUri(COOKBOOK_ADDRESS_0, { lamports: 1_000_000_000n }), `solana:${COOKBOOK_ADDRESS_0}?amount=1`);
  assert.equal(solanaPayUri(COOKBOOK_ADDRESS_0, { lamports: 1n }), `solana:${COOKBOOK_ADDRESS_0}?amount=0.000000001`);
  assert.equal(
    solanaPayUri(COOKBOOK_ADDRESS_0, { lamports: 25_000_000n, label: "Grantly", message: "Top up & give" }),
    `solana:${COOKBOOK_ADDRESS_0}?amount=0.025&label=Grantly&message=Top%20up%20%26%20give`,
  );
});

test("USD <-> SOL conversion", () => {
  // $10 at $200/SOL = 0.05 SOL
  assert.equal(usdCentsToLamports(1000, 200), 50_000_000n);
  assert.equal(lamportsToUsdCents(50_000_000n, 200), 1000);
  // Rounds lamports down (never overspend), cents to nearest.
  assert.equal(usdCentsToLamports(100, 3), 333_333_333n);
  assert.equal(lamportsToUsdCents(333_333_333n, 3), 100);
  assert.equal(lamportsToUsdCents(1n, 150), 0);
  assert.throws(() => usdCentsToLamports(100, 0));
  assert.throws(() => usdCentsToLamports(-1, 100));
  assert.equal(formatSol(50_000_000n), "0.05");
  assert.equal(formatSol(1_234_567_891n, 9), "1.234567891");
  assert.equal(formatSol(2_000_000_000n), "2.00");
  assert.equal(parseSol("0.5"), 500_000_000n);
  assert.equal(parseSol("1.0000000001"), null);
  assert.equal(parseSol("abc"), null);
});

test("send planning keeps the fee and the rent-exempt reserve", () => {
  const rent = RENT_EXEMPT_MIN_LAMPORTS; // 890,880 lamports ≈ 0.00089 SOL
  const fee = 5000n;
  const balance = 100_000_000n; // 0.1 SOL
  assert.deepEqual(planTransfer({ balance, amount: 50_000_000n, recipientBalance: 1n }).ok, true);
  const max = balance - fee - rent;
  assert.equal(planTransfer({ balance, amount: 1n, recipientBalance: 1n }).maxSendable, max);
  assert.equal(planTransfer({ balance, amount: max, recipientBalance: 1n }).ok, true);
  assert.equal(planTransfer({ balance, amount: max + 1n, recipientBalance: 1n }).reason, "would-break-reserve");
  assert.equal(planTransfer({ balance, amount: balance, recipientBalance: 1n }).reason, "insufficient");
  // First transfer into a brand-new account must cover its rent-exempt minimum.
  assert.equal(planTransfer({ balance, amount: rent - 1n, recipientBalance: 0n }).reason, "recipient-needs-rent");
  assert.equal(planTransfer({ balance, amount: rent, recipientBalance: 0n }).ok, true);
  assert.equal(planTransfer({ balance: 0n, amount: 1n, recipientBalance: 1n }).maxSendable, 0n);
  assert.equal(planTransfer({ balance, amount: 0n, recipientBalance: 1n }).reason, "amount-too-small");
});

test("price fetch falls back across sources", async () => {
  const calls: string[] = [];
  const p = await fetchSolPrice(async (url) => {
    calls.push(url);
    if (url.includes("coingecko")) return { ok: false, json: async () => ({}) };
    if (url.includes("binance")) return { ok: true, json: async () => ({ symbol: "SOLUSDT", price: "142.50000000" }) };
    throw new Error("unexpected");
  });
  assert.equal(p.usd, 142.5);
  assert.equal(p.source, "Binance");
  assert.equal(calls.length, 2);
  const j = await fetchSolPrice(async (url) => {
    if (url.includes("jup.ag")) return { ok: true, json: async () => ({ So11111111111111111111111111111111111111112: { usdPrice: 150.25 } }) };
    throw new Error("down");
  });
  assert.equal(j.source, "Jupiter");
  await assert.rejects(fetchSolPrice(async () => { throw new Error("offline"); }));
});
