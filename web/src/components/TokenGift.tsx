/**
 * "Pay with any Solana token" UI (built 2026-12-07): the token picker, the plain-words safety block, and the
 * gift receipt. Token prices, liquidity and safety come from CoinGecko's on-chain API (GeckoTerminal), which is
 * credited wherever they show. Gifts in tokens are sent directly to the receiver (no swap).
 */
import { useEffect, useState } from "react";
import { onchain } from "../lib/onchainClient";
import { listWalletTokens, mintOnChain, type WalletToken } from "../lib/tokens";
import { useLocalValue } from "../lib/localValue";
import { formatFiat } from "../shared/localMoney";
import { formatSol } from "../shared/solMath";
import { formatTokenAmount, MIN_LIQUIDITY_USD, TOKEN_PROGRAM, tokenUnitsToUsdCents, type SafetyResult, type TokenMarket } from "../shared/onchain";
import type { GiftReceipt } from "../shared/receipt";
import { CgAttribution, GtAttribution } from "./LocalValue";
import { IconCheck } from "./Icons";

/** A token the giver chose and that passed the safety check. */
export interface TokenChoice {
  mint: string;
  symbol: string;
  decimals: number;
  balance: bigint;
  priceUsd: number;
  safety: SafetyResult;
}

/** Dev/screenshot only: a wallet's tokens plus what the chain says about each mint. */
export interface DevTokenFixture {
  tokens: WalletToken[];
  mints: Record<string, { program: string; decimals: number; mintAuthority: string | null; freezeAuthority: string | null }>;
}

interface Row {
  t: WalletToken;
  m: TokenMarket | null;
}

/** Quick pre-check from the one-call market data (the full check runs when a token is tapped). */
function quickBlock(r: Row): string | null {
  if (r.t.program !== TOKEN_PROGRAM) return "Not supported yet";
  if (!r.m?.priceUsd) return "Can't be valued";
  if (r.m.reserveUsd !== null && r.m.reserveUsd < MIN_LIQUIDITY_USD) return "Too little trading";
  return null;
}

export function TokenPicker({
  owner,
  solLamports,
  solUsd,
  selected,
  onPick,
  onClose,
  fixture,
}: {
  owner: string;
  solLamports: bigint | null;
  solUsd: number | null;
  selected: string | null;
  onPick: (t: TokenChoice | null) => void;
  onClose: () => void;
  fixture?: DevTokenFixture;
}) {
  const { fiat, toLocal } = useLocalValue();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<{ symbol: string; safety: SafetyResult } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    (async () => {
      setError(null);
      const tokens = fixture ? fixture.tokens : await listWalletTokens(owner);
      const market = await onchain.tokens(tokens.map((t) => t.mint)).catch(() => [] as TokenMarket[]);
      if (live) setRows(tokens.map((t) => ({ t, m: market.find((m) => m.mint === t.mint) ?? null })));
    })().catch(() => live && setError("Couldn't read the tokens in your wallet. Check your connection."));
    return () => {
      live = false;
    };
  }, [owner, fixture, attempt]);

  const local = (usdCents: number | null) => {
    if (usdCents === null) return null;
    const v = fiat === "usd" ? usdCents / 100 : toLocal(usdCents);
    return v === null ? `$${(usdCents / 100).toFixed(2)}` : formatFiat(v, fiat);
  };

  async function choose(r: Row) {
    setBlocked(null);
    setChecking(r.t.mint);
    try {
      const chain = fixture ? fixture.mints[r.t.mint] ?? null : await mintOnChain(r.t.mint).catch(() => null);
      const symbol = r.m?.symbol ?? "this token";
      const c = await onchain.check(r.t.mint, symbol, chain ? { program: chain.program, freezeAuthority: chain.freezeAuthority, mintAuthority: chain.mintAuthority } : { program: r.t.program });
      const price = c.market?.priceUsd ?? null;
      if (!c.safety.ok || !price) return setBlocked({ symbol: c.market?.symbol ?? symbol, safety: c.safety });
      onPick({ mint: r.t.mint, symbol: c.market?.symbol ?? symbol, decimals: chain?.decimals ?? r.t.decimals, balance: r.t.units, priceUsd: price, safety: c.safety });
    } catch {
      setError("Couldn't check this token right now. Try again in a minute.");
    } finally {
      setChecking(null);
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose} style={{ zIndex: 70 }}>
      <div className="sheet stack" role="dialog" aria-labelledby="pay-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <h2 id="pay-title">Pay with</h2>
        <p className="help" style={{ marginTop: -6 }}>Any token in your wallet that can be safely valued. It arrives in the receiver's wallet as that token.</p>
        <div className="cur-list" role="radiogroup">
          <button type="button" role="radio" aria-checked={selected === null} className="cur-item token-item" onClick={() => onPick(null)}>
            <span className="token-dot">◎</span>
            <span className="cur-name"><strong>SOL</strong><span className="small muted num">{solLamports === null ? "…" : `${formatSol(solLamports)} SOL`}</span></span>
            <span className="cur-rate small muted num">{solLamports !== null && solUsd ? local(Math.round((Number(solLamports) / 1e9) * solUsd * 100)) : ""}</span>
            {selected === null && <IconCheck size={18} />}
          </button>
          {rows === null && !error && <div className="sk" style={{ height: 56, borderRadius: 12 }} />}
          {rows?.map((r) => {
            const why = quickBlock(r);
            const usdCents = r.m?.priceUsd ? tokenUnitsToUsdCents(r.t.units, r.m.priceUsd, r.t.decimals) : null;
            return (
              <button key={r.t.mint} type="button" role="radio" aria-checked={selected === r.t.mint} className={`cur-item token-item ${why ? "token-blocked" : ""}`} onClick={() => void choose(r)} disabled={!!checking}>
                {r.m?.imageUrl ? <img className="token-dot" src={r.m.imageUrl} alt="" loading="lazy" /> : <span className="token-dot">{(r.m?.symbol ?? "?").slice(0, 1)}</span>}
                <span className="cur-name">
                  <strong>{r.m?.symbol ?? `${r.t.mint.slice(0, 4)}…`}</strong>
                  <span className="small muted num">{formatTokenAmount(r.t.units, r.t.decimals)}</span>
                </span>
                <span className="cur-rate small num">
                  {checking === r.t.mint ? <span className="spinner" aria-hidden="true" /> : why ? <span className="chip chip-warn">{why}</span> : <span className="muted">{local(usdCents)}</span>}
                </span>
                {selected === r.t.mint && <IconCheck size={18} />}
              </button>
            );
          })}
          {rows?.length === 0 && <p className="help">No other tokens in this wallet yet.</p>}
        </div>
        {blocked && <SafetyBlock symbol={blocked.symbol} safety={blocked.safety} />}
        {error && (
          <div className="alert alert-danger small price-status" role="alert">
            <span>{error}</span>
            <button type="button" className="btn btn-sm" onClick={() => setAttempt((a) => a + 1)}>Retry</button>
          </div>
        )}
        <p className="help center"><GtAttribution /></p>
      </div>
    </div>
  );
}

/** Why a token can't be used, in plain words. */
export function SafetyBlock({ symbol, safety }: { symbol: string; safety: SafetyResult }) {
  return (
    <div className="alert alert-danger stack safety-block" role="alert" style={{ gap: 6 }}>
      <strong>You can't give with {symbol}</strong>
      {safety.blocks.map((b) => (
        <p key={b.code} className="small" style={{ margin: 0 }}>{b.text}</p>
      ))}
      <p className="small muted" style={{ margin: 0 }}>Nothing was sent. Pick SOL or another token.</p>
      <span><GtAttribution /></span>
    </div>
  );
}

/** Notes that don't block a token (e.g. "USDC can be frozen by its issuer"). */
export function SafetyNotes({ safety }: { safety: SafetyResult }) {
  if (!safety.notes.length) return null;
  return (
    <ul className="small muted safety-notes">
      {safety.notes.map((n) => <li key={n}>{n}</li>)}
    </ul>
  );
}

/**
 * The gift receipt: value in NGN and USD at the moment the gift landed (block time), from CoinGecko, saved with
 * the gift by the verifier. Before verification, an estimate at the price used to send is shown and labelled.
 */
export function GiftReceiptCard({ receipt, estimate = false, explorerUrl }: { receipt: GiftReceipt; estimate?: boolean; explorerUrl?: string | null }) {
  const a = receipt.asset;
  const sent = a.kind === "sol" ? `${formatSol(BigInt(a.lamports))} SOL` : `${formatTokenAmount(BigInt(a.units), a.decimals)} ${a.symbol}`;
  const unit = a.kind === "sol" ? "SOL" : a.symbol;
  const when = new Date(receipt.pricedAt * 1000);
  const time = when.toLocaleString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="receipt card-flat stack" aria-label="Gift receipt">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="label-sm">{estimate ? "Receipt (estimate)" : "Gift receipt"}</span>
        <span className="small muted">{time} WAT</span>
      </div>
      <div className="receipt-big num">{receipt.ngn !== null ? formatFiat(receipt.ngn, "ngn") : `$${(receipt.usdCents / 100).toFixed(2)}`}</div>
      <div className="kv small"><span>US dollars</span><strong className="num">${(receipt.usdCents / 100).toFixed(2)}</strong></div>
      {receipt.goal && <div className="kv small"><span>{receipt.goal.code.toUpperCase()}</span><strong className="num">{formatFiat(receipt.goal.amount, receipt.goal.code)}</strong></div>}
      <div className="kv small"><span>Sent</span><span className="num">{sent}</span></div>
      <div className="kv small"><span>1 {unit} then</span><span className="num">${receipt.unitUsd < 0.01 ? receipt.unitUsd.toPrecision(3) : receipt.unitUsd.toFixed(2)}{receipt.ngnPerUsd ? ` · $1 = ${formatFiat(receipt.ngnPerUsd, "ngn")}` : ""}</span></div>
      <p className="small muted" style={{ margin: 0 }}>
        {estimate ? "At the price used to send. The verified value at the transaction's block time replaces this once it's recorded." : "Valued at the transaction's block time. This never changes."}
      </p>
      <div className="row-wrap small" style={{ gap: 8 }}>
        <CgAttribution />
        {a.kind === "spl" && <GtAttribution />}
        {explorerUrl && <a href={explorerUrl} target="_blank" rel="noreferrer">View on explorer</a>}
      </div>
    </div>
  );
}
