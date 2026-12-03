/** Mainnet switch (2026-12-03): cluster defaults, RPC failover, and fiat -> lamports rounding. */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { failoverFetch, type RpcFetch } from "../src/lib/rpcFailover";
import { CLUSTERS, explorerTxUrl, resolveCluster } from "../src/shared/appConfig";
import { fiatToUsdCents } from "../src/shared/localMoney";
import { lamportsToUsdCents, planTransfer, usdCentsToLamports } from "../src/shared/solMath";

test("mainnet is the default cluster; devnet only when asked", () => {
  assert.equal(resolveCluster(undefined).key, "mainnet-beta");
  assert.equal(resolveCluster("").key, "mainnet-beta");
  assert.equal(resolveCluster("devnet").key, "devnet");
  assert.equal(CLUSTERS["mainnet-beta"].testFundsOnly, false);
  assert.equal(explorerTxUrl(CLUSTERS["mainnet-beta"], "abc"), "https://explorer.solana.com/tx/abc");
  assert.ok(CLUSTERS["mainnet-beta"].fallbackRpcs.length >= 1);
});

const res = (status: number, body: string) => ({ ok: status >= 200 && status < 300, status, clone: () => ({ text: async () => body }) });

test("failover moves past 403/429/outage JSON and network errors, drops solana-client header", async () => {
  const seen: string[] = [];
  const base: RpcFetch = async (url, init) => {
    seen.push(url);
    assert.equal(init.headers?.["solana-client"], undefined);
    if (url === "a") return res(403, "forbidden");
    if (url === "b") throw new TypeError("Failed to fetch");
    if (url === "c") return res(200, '{"jsonrpc":"2.0","id":1,"error":{"code":-32603,"message":"Internal"}}');
    return res(200, '{"jsonrpc":"2.0","id":1,"result":42}');
  };
  const f = failoverFetch(["a", "b", "c", "d"], base);
  const r = await f("a", { method: "POST", headers: { "Content-Type": "application/json", "solana-client": "js/1" }, body: "{}" });
  assert.equal(r.status, 200);
  assert.deepEqual(seen, ["a", "b", "c", "d"]);
  seen.length = 0;
  await f("a", { method: "POST", headers: {}, body: "{}" });
  assert.deepEqual(seen, ["d"], "remembers the endpoint that worked");
});

test("failover does NOT hide a real preflight failure (-32002)", async () => {
  const seen: string[] = [];
  const pre = '{"jsonrpc":"2.0","id":1,"error":{"code":-32002,"message":"Transaction simulation failed: insufficient lamports"}}';
  const f = failoverFetch(["a", "b"], async (u) => (seen.push(u), res(200, pre)));
  const r = await f("a", { body: "{}" });
  assert.equal(await r.clone().text(), pre);
  assert.deepEqual(seen, ["a"]);
});

test("naira -> USD cents -> lamports stays within half a cent and never overspends", () => {
  // Real CoinGecko rates (2026-12-03): 1 SOL = $70.71 = ₦95,897
  const snap = { rates: { usd: 70.71, ngn: 95897 } };
  for (const naira of [1000, 5000, 10000, 25000, 1234, 99999]) {
    const cents = fiatToUsdCents(naira, snap, "ngn")!;
    const lamports = usdCentsToLamports(cents, 70.71);
    const exact = (naira / 95897) * 1e9; // lamports the naira amount is worth
    const errNaira = Math.abs(Number(lamports) - exact) / 1e9 * 95897;
    const halfCentInNaira = 0.005 * (95897 / 70.71);
    assert.ok(errNaira <= halfCentInNaira + 0.01, `₦${naira}: off by ₦${errNaira.toFixed(2)}`);
    assert.ok(lamportsToUsdCents(lamports, 70.71) <= cents, "never sends more than the cents shown");
  }
  // ₦5,000 at these rates is $3.69 -> 52,184,980 lamports (0.0522 SOL)
  assert.equal(fiatToUsdCents(5000, snap, "ngn"), 369);
  assert.equal(usdCentsToLamports(369, 70.71), 52_184_980n);
});

test("send checks: new recipient needs rent-exempt minimum; sender keeps fee + reserve", () => {
  const rent = 890_880n, fee = 5_000n;
  assert.equal(planTransfer({ balance: 10_000_000n, amount: 500_000n, recipientBalance: 0n, fee, rentExemptMin: rent }).reason, "recipient-needs-rent");
  assert.equal(planTransfer({ balance: 10_000_000n, amount: 9_200_000n, recipientBalance: 1n, fee, rentExemptMin: rent }).reason, "would-break-reserve");
  assert.equal(planTransfer({ balance: 1_000_000n, amount: 2_000_000n, recipientBalance: 1n, fee, rentExemptMin: rent }).reason, "insufficient");
  const ok = planTransfer({ balance: 10_000_000n, amount: 9_104_120n, recipientBalance: 0n, fee, rentExemptMin: rent });
  assert.ok(ok.ok);
  assert.equal(ok.maxSendable, 9_104_120n);
});
