import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { addressUrl, APP_NAME, CLUSTER, LIMITS, txUrl } from "../config";
import { EmptyState, Toast } from "../components/Bits";
import { IconArrowDown, IconArrowUp, IconCopy, IconGift, IconHeart, IconLock, IconRefresh } from "../components/Icons";
import { TopBar } from "../components/Layout";
import { PriceNote, usdOf, UsdSol } from "../components/Money";
import { Explain, Explainers } from "../components/Explain";
import { PasswordModal } from "../components/PasswordModal";
import { WalletSkeleton } from "../components/Skeleton";
import { db } from "../firebase";
import { checkSolAddress } from "../lib/address";
import { useAuth } from "../lib/auth";
import { timeAgo, tsMillis, usdFromCents } from "../lib/format";
import { useBalance, usePrice } from "../lib/hooks";
import type { SolPrice } from "../lib/price";
import { estimateFee, explainSendError, getLamports, rentExemptMin, sendSol } from "../lib/solana";
import { solanaPayUri } from "../lib/solanaPay";
import type { GiftDoc } from "../lib/types";
import { readKeystore, unlockWallet } from "../lib/vault";
import { formatSol, lamportsToUsdCents, parseSol, planTransfer } from "../shared/solMath";

export default function Wallet() {
  const { user, profile } = useAuth();
  const address = profile?.address ?? null;
  const { lamports, error: balErr, loading, refresh } = useBalance(address);
  const { price, error: priceErr, refresh: refreshPrice } = usePrice();
  const [tab, setTab] = useState<"receive" | "withdraw">("receive");
  const [backedUp, setBackedUp] = useState<boolean | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const clearToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (user) readKeystore(user.uid).then((k) => setBackedUp(k?.backedUp ?? false)).catch(() => setBackedUp(null));
  }, [user]);

  if (!profile || !address) return (<><TopBar title="Wallet" /><WalletSkeleton /></>);

  return (
    <>
      <TopBar
        title="Wallet"
        right={
          <button className="icon-btn" aria-label="Refresh balance" onClick={() => { void refresh(); refreshPrice(); }} disabled={loading}>
            {loading ? <span className="spinner" /> : <IconRefresh />}
          </button>
        }
      />
      <div className="page-pad stack-lg">
        {backedUp === false && (
          <Link to="/wallet/backup" className="alert alert-warn backup-banner" style={{ textDecoration: "none" }}>
            <IconLock size={18} />
            <span><strong>Back up your recovery phrase.</strong> Without it, a forgotten password means losing your funds. Tap to do it now.</span>
          </Link>
        )}
        <div className="balance-card stack">
          <div className="row">
            <span className="balance-sub">Balance</span>
            <span className="spacer" />
            <span className={`chip ${CLUSTER.testFundsOnly ? "chip-warn" : "chip-ok"}`}>{CLUSTER.label}</span>
          </div>
          <UsdSol lamports={lamports} price={price} big />
          {balErr && (
            <div className="price-status small" role="status">
              <span className="error-text">{balErr} Your SOL is safe; this only affects what we can show.</span>
              <button type="button" className="btn btn-sm" onClick={() => void refresh()} disabled={loading}>Try again</button>
            </div>
          )}
          <PriceNote price={price} error={priceErr} onRetry={refreshPrice} />
        </div>
        <Explainers keys={["sol", "usdt"]} />

        <div className="segmented" role="tablist">
          <button role="tab" aria-selected={tab === "receive"} onClick={() => setTab("receive")}><IconArrowDown size={16} /> Add funds</button>
          <button role="tab" aria-selected={tab === "withdraw"} onClick={() => setTab("withdraw")}><IconArrowUp size={16} /> Withdraw</button>
        </div>

        {tab === "receive" ? (
          <Receive address={address} onCopied={() => setToast("Address copied")} />
        ) : (
          <Withdraw address={address} uid={user!.uid} balance={lamports} price={price} onDone={(m) => { setToast(m); void refresh(); }} />
        )}

        <Link to="/wallet/seed" className="card row" style={{ color: "inherit", textDecoration: "none" }}>
          <span className="feature-icon" style={{ margin: 0 }}><IconLock /></span>
          <div>
            <strong>Recovery phrase</strong>
            <div className="small muted">Back up your wallet or open it in Phantom or Solflare.</div>
          </div>
        </Link>

        <History uid={user!.uid} address={address} />
      </div>
      <Toast message={toast} onDone={clearToast} />
    </>
  );
}

function Receive({ address, onCopied }: { address: string; onCopied: () => void }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      onCopied();
    } catch {
      /* clipboard blocked: the address is selectable */
    }
  }
  return (
    <div className="card stack-lg">
      <div className="qr-wrap"><QRCodeSVG value={solanaPayUri(address, { label: APP_NAME })} size={180} level="M" /></div>
      <div className="field">
        <span className="label">Your SOL address</span>
        <div className="address-box">
          <span className="mono" style={{ flex: 1 }}>{address}</span>
          <button className="icon-btn" aria-label="Copy address" onClick={copy}><IconCopy size={18} /></button>
        </div>
      </div>
      <div className="alert alert-warn small">
        Send only <strong>SOL</strong> on the <strong>Solana</strong> network. On Binance or another exchange choose <strong>Withdraw → SOL → Network: Solana (SOL)</strong>. Other coins or networks will be lost.
        {CLUSTER.testFundsOnly && <> This app is on <strong>devnet</strong>: use free test SOL from <a href="https://faucet.solana.com" target="_blank" rel="noreferrer">faucet.solana.com</a>, not real SOL.</>}
      </div>
      <Explain k="addFunds" />
      <p className="help">Your balance updates as soon as the network confirms (usually seconds). Tap refresh to check.</p>
    </div>
  );
}

const DAY_KEY = "grantly-withdrawn-today";
function withdrawnTodayCents(): number {
  try {
    const v = JSON.parse(localStorage.getItem(DAY_KEY) ?? "{}") as { day?: string; cents?: number };
    return v.day === new Date().toISOString().slice(0, 10) ? v.cents ?? 0 : 0;
  } catch {
    return 0;
  }
}
function addWithdrawn(cents: number) {
  try {
    localStorage.setItem(DAY_KEY, JSON.stringify({ day: new Date().toISOString().slice(0, 10), cents: withdrawnTodayCents() + cents }));
  } catch {
    /* ignore */
  }
}

function Withdraw({ address, uid, balance, price, onDone }: { address: string; uid: string; balance: bigint | null; price: SolPrice | null; onDone: (m: string) => void }) {
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ to: string; lamports: bigint } | null>(null);
  const [sig, setSig] = useState<string | null>(null);

  async function review(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const dest = checkSolAddress(to, [address]);
    if (!dest.ok) return setError(dest.reason);
    const lamports = parseSol(amount);
    if (lamports === null || lamports <= 0n) return setError("Enter an amount in SOL, like 0.25.");
    if (balance === null || !price) return setError("Still loading your balance and the SOL price.");
    const cents = lamportsToUsdCents(lamports, price.usd);
    if (cents < LIMITS.MIN_WITHDRAW_USD * 100) return setError(`The smallest withdrawal is about $${LIMITS.MIN_WITHDRAW_USD}.`);
    if (withdrawnTodayCents() + cents > LIMITS.MAX_WITHDRAW_USD_PER_DAY * 100) return setError(`For your safety, withdrawals from this app are limited to about $${LIMITS.MAX_WITHDRAW_USD_PER_DAY} a day.`);
    let recipientBalance: bigint, rent: bigint, fee: bigint, fresh: bigint;
    try {
      [recipientBalance, rent, fee, fresh] = await Promise.all([getLamports(dest.address), rentExemptMin(), estimateFee(dest.address), getLamports(address)]);
    } catch {
      return setError("Can't reach Solana right now. Try again.");
    }
    const plan = planTransfer({ balance: fresh, amount: lamports, recipientBalance, fee, rentExemptMin: rent });
    if (!plan.ok) {
      if (plan.reason === "recipient-needs-rent") return setError(`New address: first transfer must be at least ${formatSol(rent)} SOL.`);
      return setError(`Max ${formatSol(plan.maxSendable)} SOL (${formatSol(plan.reserve + plan.fee)} SOL stays for fee and reserve).`);
    }
    setConfirming({ to: dest.address, lamports });
  }

  async function max() {
    if (balance === null) return;
    const rent = await rentExemptMin();
    const p = planTransfer({ balance, amount: 1n, recipientBalance: 1n, rentExemptMin: rent });
    setAmount(formatSol(p.maxSendable, 9));
  }

  return (
    <form className="card stack" onSubmit={review}>
      <label className="field">
        <span className="label">Send to (Solana address)</span>
        <input className="input mono" style={{ fontSize: "0.9rem" }} placeholder="e.g. your Binance SOL deposit address" autoComplete="off" spellCheck={false} value={to} onChange={(e) => setTo(e.target.value)} />
      </label>
      <label className="field">
        <span className="label">Amount (SOL)</span>
        <div className="row">
          <input className="input input-money" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} />
          <button type="button" className="btn btn-sm" onClick={max}>Max</button>
        </div>
        <span className="help num">≈ ${amount && parseSol(amount) !== null ? usdOf(parseSol(amount), price) : "0.00"} USDT at today's price</span>
      </label>
      <p className="help">Fee ≈ 0.000005 SOL. Real SOL. Transfers can't be reversed.</p>
      {error && <p className="alert alert-danger" role="alert">{error}</p>}
      {sig && <p className="alert alert-ok small">Sent. <a href={txUrl(sig)} target="_blank" rel="noreferrer">View on explorer</a></p>}
      <button className="btn btn-primary btn-block">Review withdrawal</button>
      {confirming && (
        <PasswordModal
          title="Confirm withdrawal"
          reason="Real SOL. Transfers can't be reversed."
          action="Confirm & send"
          onCancel={() => setConfirming(null)}
          onSubmit={async (pw) => {
            const seed = await unlockWallet(uid, pw);
            try {
              const s = await sendSol(seed, confirming.to, confirming.lamports, setSig);
              if (price) addWithdrawn(lamportsToUsdCents(confirming.lamports, price.usd));
              setSig(s);
              setTo("");
              setAmount("");
              setConfirming(null);
              onDone("Withdrawal sent");
            } catch (e) {
              throw new Error(explainSendError(e));
            }
          }}
        >
          <div className="alert stack small">
            <div className="kv"><span>Amount</span><strong className="num">{formatSol(confirming.lamports, 9)} SOL</strong></div>
            <div className="kv"><span>Value</span><span className="num">≈ ${usdOf(confirming.lamports, price)} USDT</span></div>
            <div className="kv"><span>To</span><span className="mono">{confirming.to}</span></div>
          </div>
        </PasswordModal>
      )}
    </form>
  );
}

function History({ uid, address }: { uid: string; address: string }) {
  const [given, setGiven] = useState<GiftDoc[] | null>(null);
  const [received, setReceived] = useState<GiftDoc[] | null>(null);
  useEffect(() => {
    const q = (field: string, set: (g: GiftDoc[]) => void) =>
      onSnapshot(query(collection(db, "gifts"), where(field, "==", uid), orderBy("createdAt", "desc"), limit(25)), (s) => set(s.docs.map((d) => ({ id: d.id, ...d.data() }) as GiftDoc)), () => set([]));
    const a = q("giverUid", setGiven);
    const b = q("receiverUid", setReceived);
    return () => { a(); b(); };
  }, [uid]);
  const rows = given && received ? [...given.map((g) => ({ g, out: true })), ...received.map((g) => ({ g, out: false }))].sort((x, y) => (tsMillis(y.g.createdAt) ?? 0) - (tsMillis(x.g.createdAt) ?? 0)) : null;
  return (
    <section className="stack" style={{ gap: 0 }}>
      <div className="row"><h2>Gifts</h2><span className="spacer" /><a className="small" href={addressUrl(address)} target="_blank" rel="noreferrer">All activity on explorer</a></div>
      {rows === null && <WalletSkeleton />}
      {rows?.length === 0 && (
        <EmptyState icon={<IconGift />} title="No gifts yet">Verified gifts appear here, each with a public receipt. Top-ups and withdrawals are on the explorer.</EmptyState>
      )}
      {rows?.map(({ g, out }) => (
        <div className="tx-row" key={`${g.id}-${out}`}>
          <span className={`tx-icon ${out ? "tx-out" : "tx-in"}`}><IconHeart size={18} /></span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{out ? "Gift sent" : "Gift received"}</div>
            <div className="small muted">{timeAgo(tsMillis(g.createdAt))} · {formatSol(BigInt(g.lamports))} SOL · <a href={g.explorerUrl} target="_blank" rel="noreferrer">receipt</a></div>
          </div>
          <strong className={`num ${out ? "tx-out" : "tx-in"}`}>{out ? "−" : "+"}${usdFromCents(g.cents)}</strong>
        </div>
      ))}
    </section>
  );
}

