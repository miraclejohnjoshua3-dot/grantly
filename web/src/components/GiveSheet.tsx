/**
 * Bottom sheet where a giver picks an amount (in their own currency or USD); the app sends the SOL equivalent
 * from their in-app wallet on Solana mainnet. Local Value (2026-12-03): live CoinGecko prices convert
 * NGN/ZAR/... to SOL. Amount path: typed fiat -> USD cents (rounded to the cent) -> lamports (rounded down).
 * Sends are checked first (fee, sender reserve, rent-exempt minimum for a new recipient) and need a second
 * tap on a one-line "real SOL" confirm. Without the gift-verifier Worker the transfer still completes and
 * the gift is queued locally for recording once the Worker is live.
 *
 * Long Tail v2 (2026-12-07): "Pay with" any SPL token in the wallet. The token is priced with CoinGecko on-chain
 * data, must pass the safety check (price, liquidity >= $10k, no freeze authority...), and is sent DIRECTLY to the
 * receiver (their token account is created if needed). No swap, so there is no slippage. Remaining need and
 * "covers X%" follow the wish's own currency (naira-first).
 */
import { doc, getDoc } from "firebase/firestore";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CLUSTER, LIMITS, txUrl, WORKER_URL } from "../config";
import { db } from "../firebase";
import { addPendingGift, removePendingGift, submitGiftUntilRecorded, type GiftResult } from "../lib/api";
import { useAuth } from "../lib/auth";
import { amountValid, usdFromCents } from "../lib/format";
import { useBalance, usePrice } from "../lib/hooks";
import { estimateFee, explainSendError, getLamports, rentExemptMin, sendSol, signatureStatus } from "../lib/solana";
import type { Post } from "../lib/types";
import { unlockedSeed, unlockWallet } from "../lib/vault";
import { BASE_FEE_LAMPORTS, formatSol, planTransfer, RENT_EXEMPT_MIN_LAMPORTS, usdCentsToLamports } from "../shared/solMath";
import { Avatar } from "./Bits";
import { IconChevronDown } from "./Icons";
import { PriceNote, usdOf } from "./Money";
import { PasswordModal } from "./PasswordModal";
import { CurrencyButton, PriceStatus, SolTrend } from "./LocalValue";
import { Explainers } from "./Explain";
import { sendingSentence } from "../lib/explainers";
import { useLocalValue } from "../lib/localValue";
import { fiatInfo, fiatPerUsd, formatFiat, formatTinyFiat, lamportsToFiat, parseFiatInput, sharePercent } from "../shared/localMoney";
import { formatTokenAmount, planTokenTransfer, TOKEN_ACCOUNT_RENT_FALLBACK, usdCentsToTokenUnits } from "../shared/onchain";
import { buildReceipt } from "../shared/receipt";
import { wishProgress } from "../shared/wishGoal";
import { receiverHasTokenAccount, sendToken, tokenAccountRent } from "../lib/tokens";
import { SafetyNotes, TokenPicker, type DevTokenFixture, type TokenChoice } from "./TokenGift";
import { GtAttribution } from "./LocalValue";

const feeCodeOf = (localReady: boolean, fiat: string) => (localReady ? fiat : "usd");

export function GiveSheet({
  post,
  onClose,
  onSuccess,
  receiverOverride,
  devTokens,
  devStart,
}: {
  post: Post;
  onClose: () => void;
  onSuccess: (r: GiftResult, post: Post) => void;
  /** dev preview only */ receiverOverride?: string;
  /** dev preview only: wallet tokens + mint data instead of RPC */ devTokens?: DevTokenFixture;
  /** dev preview only: open with the token picker / a token already chosen */ devStart?: { picker?: boolean; token?: TokenChoice; amount?: string; receiverHasAccount?: boolean };
}) {
  const { user, profile } = useAuth();
  const { lamports: balance } = useBalance(profile?.address);
  const { price, error: priceErr, refresh: refreshPrice } = usePrice();
  const { fiat, snap, toUsdCents, toLocal, retry: retryLocal } = useLocalValue();
  const localReady = fiat !== "usd" && toLocal(100) !== null;
  const [useLocal, setUseLocal] = useState(true);
  const local = localReady && useLocal;
  const [usd, setUsd] = useState(devStart?.amount ?? ""); // what the giver typed (local currency or USD)
  const [token, setToken] = useState<TokenChoice | null>(devStart?.token ?? null);
  const [picker, setPicker] = useState(!!devStart?.picker);
  const [recvAta, setRecvAta] = useState<boolean | null>(devStart?.receiverHasAccount ?? null);
  const [ataRent, setAtaRent] = useState<bigint>(TOKEN_ACCOUNT_RENT_FALLBACK);
  const [receiver, setReceiver] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [askPw, setAskPw] = useState(false);
  const [sentSig, setSentSig] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [rent, setRent] = useState<bigint>(RENT_EXEMPT_MIN_LAMPORTS);
  useEffect(() => {
    void rentExemptMin().then(setRent);
  }, []);
  useEffect(() => setConfirm(false), [usd, useLocal, token]);
  // For a token gift: does the receiver already have an account for it? If not, the giver pays its one-time rent.
  useEffect(() => {
    if (!token || !receiver || devStart?.receiverHasAccount !== undefined) return;
    setRecvAta(null);
    void receiverHasTokenAccount(receiver, token.mint).then(setRecvAta).catch(() => setRecvAta(false));
    void tokenAccountRent().then(setAtaRent);
  }, [token, receiver, devStart?.receiverHasAccount]);

  useEffect(() => {
    if (receiverOverride) return setReceiver(receiverOverride);
    getDoc(doc(db, "users", post.authorId)).then((s) => setReceiver((s.get("address") as string) ?? null)).catch(() => setReceiver(null));
  }, [post.authorId, receiverOverride]);

  // Naira-first: what's left is measured in the wish's own currency, converted to USD at today's rate.
  const progress = wishProgress(post, snap, fiat);
  const remainingCents = progress.remainingUsdCents;
  const typed = usd === "" ? null : local ? parseFiatInput(usd, fiat) : amountValid(usd) ? Number(usd) : null;
  const invalid = usd !== "" && typed === null;
  const cents = typed === null ? 0 : (local ? toUsdCents(typed) : Math.round(typed * 100)) ?? 0;
  const show = (c: number) => (local ? formatFiat(toLocal(c), fiat) : `$${usdFromCents(c)}`);
  // The giver's own amount, exactly as typed (₦5,000, not a ₦5,004 round trip through USD cents).
  const shown = local && typed !== null ? formatFiat(typed, fiat) : show(cents);
  const remainingLocal = localReady ? (progress.viewer?.remaining ?? toLocal(remainingCents)) : null;
  const tooLow = usd !== "" && !invalid && cents < LIMITS.MIN_GIVE_USD * 100;
  const tooHigh = cents > LIMITS.MAX_GIVE_USD * 100;
  const lamports = !token && price && cents > 0 ? usdCentsToLamports(cents, price.usd) : null;
  const units = token && cents > 0 ? usdCentsToTokenUnits(cents, token.priceUsd, token.decimals) : null;
  const tokenPlan =
    token && units !== null && balance !== null && recvAta !== null
      ? planTokenTransfer({ tokenBalance: token.balance, amount: units, solBalance: balance, receiverHasAccount: recvAta, fee: BASE_FEE_LAMPORTS, accountRent: ataRent, reserve: rent })
      : null;
  // Sender must keep the rent-exempt minimum after amount + fee (Solana rejects anything else).
  const short = token ? !!tokenPlan && !tokenPlan.ok : lamports !== null && balance !== null && lamports + BASE_FEE_LAMPORTS + rent > balance;
  const sendText = token ? (units === null ? "…" : `${formatTokenAmount(units, token.decimals)} ${token.symbol}`) : lamports === null ? "…" : `${formatSol(lamports)} SOL`;
  const accountFeeLocal = token && recvAta === false ? lamportsToFiat(ataRent, price?.usd, feeCodeOf(localReady, fiat) === "usd" ? 1 : fiatPerUsd(snap, fiat)) : null;
  const first = post.authorName.split(" ")[0];
  // Fee in the giver's own money ("less than ₦1"), so the cost of sending is never a mystery.
  const feeCode = localReady ? fiat : "usd";
  const feeLocal = lamportsToFiat(BASE_FEE_LAMPORTS, price?.usd, feeCode === "usd" ? 1 : fiatPerUsd(snap, feeCode));

  async function give(seed: Uint8Array) {
    if (token) return giveToken(seed);
    if (!user || !receiver || lamports === null || balance === null) return;
    setError(null);
    setBusy("Checking…");
    let inFlight: string | null = null;
    try {
      const [recipientBalance, rentNow, fee, fresh] = sentSig
        ? [1n, 0n, 0n, balance]
        : await Promise.all([getLamports(receiver), rentExemptMin(), estimateFee(receiver), profile?.address ? getLamports(profile.address) : Promise.resolve(balance)]);
      const plan = sentSig ? { ok: true as const, reason: undefined, maxSendable: 0n } : planTransfer({ balance: fresh, amount: lamports, recipientBalance, fee, rentExemptMin: rentNow });
      if (!plan.ok) {
        setError(
          plan.reason === "recipient-needs-rent"
            ? `${first}'s wallet is new. First gift must be at least ${formatSol(rentNow)} SOL (≈ $${usdOf(rentNow, price)}).`
            : `Max you can give: ${formatSol(plan.maxSendable)} SOL (≈ $${usdOf(plan.maxSendable, price)}). The rest covers fee and reserve.`,
        );
        return;
      }
      let sig = sentSig;
      if (!sig) {
        setBusy("Sending…");
        sig = await sendSol(seed, receiver, lamports, (s) => {
          // Keep the signature the moment it is broadcast, so a slow confirmation is never lost.
          inFlight = s;
          setSentSig(s);
          addPendingGift({ postId: post.id, signature: s, at: Date.now() });
        });
      } else {
        setBusy("Checking…");
        const st = await signatureStatus(sig);
        if (st === "failed") {
          removePendingGift(sig);
          setSentSig(null);
          setError("Transfer failed on-chain. Nothing was sent.");
          return;
        }
        if (st === "unknown") {
          setError("Still confirming. Check the explorer.");
          return;
        }
      }
      const ngnPerUsd = fiatPerUsd(snap, "ngn");
      const estimate = price ? buildReceipt({ asset: { kind: "sol", lamports: lamports.toString() }, unitUsd: price.usd, pricedAt: Math.floor(Date.now() / 1000), ngnPerUsd, sources: { unit: price.source, fx: ngnPerUsd ? "coingecko-spot" : null } }) : null;
      const sent: GiftResult = { status: "pending", signature: sig, explorerUrl: txUrl(sig), amountUsd: usdFromCents(cents), sol: formatSol(lamports), rankUp: null, newBadges: [], postFunded: false, asset: { kind: "sol" }, receipt: estimate };
      if (!WORKER_URL) {
        // No verifier deployed yet: the SOL has arrived on-chain; the gift stays queued (pending) on this device.
        onSuccess(sent, post);
        return;
      }
      setBusy("Recording…");
      const r = await submitGiftUntilRecorded(post.id, sig, () => setBusy("Finalizing…")).catch(() => sent);
      if (r.status === "recorded") removePendingGift(sig);
      onSuccess(r.status === "recorded" ? r : sent, post);
    } catch (e) {
      const raw = e instanceof Error ? e.message : String(e);
      if (inFlight && /rejected|expired/i.test(raw)) {
        // Broadcast but never landed (or failed): nothing moved, so drop it.
        removePendingGift(inFlight);
        setSentSig(null);
      }
      setError(explainSendError(e));
    } finally {
      setBusy(null);
    }
  }

  /** Token gift: re-check balances, send the token straight to the receiver, then record it like a SOL gift. */
  async function giveToken(seed: Uint8Array) {
    if (!user || !receiver || !token || units === null) return;
    setError(null);
    setBusy("Checking…");
    let inFlight: string | null = null;
    try {
      let sig = sentSig;
      if (!sig) {
        const [hasAta, solNow, rentNow] = await Promise.all([receiverHasTokenAccount(receiver, token.mint), profile?.address ? getLamports(profile.address) : Promise.resolve(balance ?? 0n), rentExemptMin()]);
        const plan = planTokenTransfer({ tokenBalance: token.balance, amount: units, solBalance: solNow, receiverHasAccount: hasAta, fee: BASE_FEE_LAMPORTS, accountRent: ataRent, reserve: rentNow });
        if (!plan.ok) {
          setError(plan.reason === "not-enough-token" ? `Not enough ${token.symbol} for this amount.` : `You need a little SOL to send ${token.symbol}: about ${formatSol(plan.solCost)} SOL for the network${plan.needsAccount ? ` and to open ${first}'s ${token.symbol} account` : ""}.`);
          return;
        }
        setBusy("Sending…");
        sig = await sendToken(seed, receiver, token.mint, units, token.decimals, (s) => {
          inFlight = s;
          setSentSig(s);
          addPendingGift({ postId: post.id, signature: s, at: Date.now() });
        });
      } else {
        setBusy("Checking…");
        const st = await signatureStatus(sig);
        if (st === "failed") {
          removePendingGift(sig);
          setSentSig(null);
          setError("Transfer failed on-chain. Nothing was sent.");
          return;
        }
        if (st === "unknown") {
          setError("Still confirming. Check the explorer.");
          return;
        }
      }
      // Estimate receipt at the price used to send; the Worker replaces it with the block-time value.
      const ngnPerUsd = fiatPerUsd(snap, "ngn");
      const estimate = buildReceipt({ asset: { kind: "spl", mint: token.mint, symbol: token.symbol, decimals: token.decimals, units: units.toString() }, unitUsd: token.priceUsd, pricedAt: Math.floor(Date.now() / 1000), ngnPerUsd, sources: { unit: "geckoterminal-spot", fx: ngnPerUsd ? "coingecko-spot" : null } });
      const sent: GiftResult = { status: "pending", signature: sig, explorerUrl: txUrl(sig), amountUsd: usdFromCents(cents), sol: null, rankUp: null, newBadges: [], postFunded: false, asset: { kind: "spl", mint: token.mint, symbol: token.symbol, amount: formatTokenAmount(units, token.decimals) }, receipt: estimate };
      if (!WORKER_URL) return onSuccess(sent, post);
      setBusy("Recording…");
      const r = await submitGiftUntilRecorded(post.id, sig, () => setBusy("Finalizing…")).catch(() => sent);
      if (r.status === "recorded") removePendingGift(sig);
      onSuccess(r.status === "recorded" ? r : sent, post);
    } catch (e) {
      const raw = e instanceof Error ? e.message : String(e);
      if (inFlight && /rejected|expired/i.test(raw)) {
        removePendingGift(inFlight);
        setSentSig(null);
      }
      setError(explainSendError(e).replace("Not enough SOL for this amount plus the fee.", `Not enough ${token.symbol} or SOL for this gift.`));
    } finally {
      setBusy(null);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || invalid || tooLow || tooHigh || !cents || short || !receiver || (token && (units === null || !tokenPlan))) return;
    if (!confirm && !sentSig) return setConfirm(true);
    const seed = user ? unlockedSeed(user.uid) : null;
    if (seed) void give(seed);
    else setAskPw(true);
  }

  return (
    <div className="sheet-backdrop" onClick={busy ? undefined : onClose}>
      <form className="sheet stack" onClick={(e) => e.stopPropagation()} onSubmit={submit} aria-labelledby="give-title">
        <div className="sheet-grip" />
        <div className="row">
          <Avatar name={post.authorName} url={post.authorAvatar} size={40} />
          <div style={{ minWidth: 0 }}>
            <h2 id="give-title">Give to {first}</h2>
            <p className="small muted num">{remainingLocal !== null ? `≈ ${formatFiat(remainingLocal, fiat)} · ` : ""}${usdFromCents(remainingCents)} left</p>
          </div>
          <span className="spacer" />
          <CurrencyButton />
        </div>

        <div className="row pay-with" style={{ justifyContent: "space-between" }}>
          <span className="label">Pay with</span>
          <button type="button" className="chip chip-btn" onClick={() => setPicker(true)} aria-label={`Paying with ${token?.symbol ?? "SOL"}. Change token`}>
            {token ? token.symbol : "SOL"} <IconChevronDown size={14} />
          </button>
        </div>

        {localReady && (
          <div className="amount-mode">
            <div className="segmented" role="tablist" aria-label="Currency for this gift">
              <button type="button" role="tab" aria-selected={local} onClick={() => { setUseLocal(true); setUsd(""); }}>{fiat.toUpperCase()}</button>
              <button type="button" role="tab" aria-selected={!local} onClick={() => { setUseLocal(false); setUsd(""); }}>USD</button>
            </div>
          </div>
        )}

        <div className="give-amounts">
          {(local ? fiatInfo(fiat).presets : LIMITS.QUICK_GIVE_USD).map((q) => (
            <button type="button" key={q} className="btn btn-sm num" aria-pressed={usd === String(q)} onClick={() => setUsd(String(q))}>
              {local ? formatFiat(q, fiat, { compact: q >= 100_000 }) : `$${q}`}
            </button>
          ))}
        </div>
        <label className="field">
          <span className="label">Amount ({local ? fiat.toUpperCase() : "USD"})</span>
          <input className="input input-money" inputMode={local && fiatInfo(fiat).decimals === 0 ? "numeric" : "decimal"} placeholder="Custom amount" value={usd} onChange={(e) => setUsd(e.target.value.replace(/[$,\s]/g, ""))} aria-invalid={invalid} />
        </label>

        {cents > 0 && !invalid && (
          <div className="worth card-flat" aria-live="polite">
            <span className="worth-big num">{shown}</span>
            <span className="small muted num">{local ? `$${usdFromCents(cents)} · ` : ""}covers {sharePercent(cents, remainingCents)}%</span>
          </div>
        )}

        <div className="alert small stack" style={{ gap: 6 }}>
          {!token && lamports !== null && cents > 0 && !invalid && <p className="sending-line" aria-live="polite">{sendingSentence(shown, formatSol(lamports), first)}</p>}
          {token && units !== null && cents > 0 && !invalid && <p className="sending-line" aria-live="polite">You're sending about {shown} ({sendText}) to {first}. {first} receives {token.symbol} directly: no swap, no slippage.</p>}
          <div className="kv"><span>You send</span><strong className="num">{sendText}</strong></div>
          {token && <div className="kv"><span>1 {token.symbol}</span><span className="num">≈ {localReady ? formatFiat((fiatPerUsd(snap, fiat) ?? 1) * token.priceUsd, fiat) : `$${token.priceUsd.toFixed(4)}`}</span></div>}
          {token && recvAta === false && <div className="kv"><span>One-time account</span><span className="num">{formatSol(ataRent)} SOL{accountFeeLocal !== null ? ` · ${formatTinyFiat(accountFeeLocal, feeCodeOf(localReady, fiat))}` : ""}</span></div>}
          {token && <div className="kv"><span>Your {token.symbol}</span><span className="num">{formatTokenAmount(token.balance, token.decimals)}</span></div>}
          <div className="kv"><span>{token ? "Your SOL (for fees)" : "Your balance"}</span><span className="num">≈ ${usdOf(balance, price)} · {balance === null ? "…" : formatSol(balance)} SOL</span></div>
          <div className="kv"><span>Network fee</span><span className="num">≈ 0.000005 SOL{feeLocal !== null ? ` · ${formatTinyFiat(feeLocal, feeCode)}` : ""}</span></div>
          <div className="kv"><span>Network</span><span>{CLUSTER.label}</span></div>
        </div>
        {token && <SafetyNotes safety={token.safety} />}
        {token && <p className="help"><GtAttribution /></p>}
        <Explainers keys={token ? ["fee", "price"] : ["sol", "fee", "price"]} />
        {!token && <SolTrend />}
        {/* Local-currency banner only while a SOL price still lets the giver give in USD; otherwise the one note below says it all. */}
        {price && <PriceStatus />}
        <PriceNote price={price} error={priceErr} onRetry={() => { refreshPrice(); retryLocal(); }} />
        {fiat !== "usd" && !localReady && snap && <p className="help">{fiat.toUpperCase()} rates unavailable · showing USD</p>}

        {invalid && <p className="error-text">{local && fiatInfo(fiat).decimals === 0 ? "Enter a whole number." : "Enter a valid amount."}</p>}
        {tooLow && <p className="error-text">Minimum ${LIMITS.MIN_GIVE_USD}{local ? ` (≈ ${show(LIMITS.MIN_GIVE_USD * 100)})` : ""}.</p>}
        {tooHigh && <p className="error-text">Maximum ${LIMITS.MAX_GIVE_USD}{local ? ` (≈ ${show(LIMITS.MAX_GIVE_USD * 100)})` : ""}.</p>}
        {short && !tooHigh && !token && <p className="error-text">Not enough SOL. <Link to="/wallet">Add SOL</Link></p>}
        {short && !tooHigh && token && tokenPlan?.reason === "not-enough-token" && <p className="error-text">Not enough {token.symbol} for this amount.</p>}
        {short && !tooHigh && token && tokenPlan?.reason === "not-enough-sol" && <p className="error-text">You need about {formatSol(tokenPlan.solCost)} SOL to send {token.symbol}{tokenPlan.needsAccount ? ` and open ${first}'s ${token.symbol} account` : ""}. <Link to="/wallet">Add SOL</Link></p>}
        {receiver === null && <p className="help">Loading…</p>}
        {confirm && !busy && !sentSig && (
          <p className="alert alert-warn small center" role="alert">
            {token ? `Real ${token.symbol}: ${sendText} goes straight to ${first}. No swap. Transfers can't be reversed.` : "Real SOL. Transfers can't be reversed."}
          </p>
        )}
        {error && <p className="alert alert-danger" role="alert">{error}</p>}

        <button className="btn btn-primary btn-block" disabled={!!busy || !cents || invalid || tooLow || tooHigh || short || !receiver || (token ? units === null || !tokenPlan : !price)}>
          {busy ? (<><span className="spinner" aria-hidden="true" /> {busy}</>) : sentSig ? "Check status" : !cents ? "Enter amount" : confirm ? `Confirm · ${shown}` : `Give ${local ? "" : "≈ "}${shown}`}
        </button>
      </form>
      {picker && profile?.address && (
        <TokenPicker
          owner={profile.address}
          solLamports={balance}
          solUsd={price?.usd ?? null}
          selected={token?.mint ?? null}
          fixture={devTokens}
          onClose={() => setPicker(false)}
          onPick={(t) => {
            setToken(t);
            setSentSig(null);
            setPicker(false);
          }}
        />
      )}
      {askPw && user && (
        <PasswordModal
          title="Unlock your wallet"
          reason="Unlocks your wallet on this device for 10 minutes."
          action="Unlock & give"
          onCancel={() => setAskPw(false)}
          onSubmit={async (pw) => {
            const seed = await unlockWallet(user.uid, pw);
            setAskPw(false);
            void give(seed);
          }}
        />
      )}
    </div>
  );
}
