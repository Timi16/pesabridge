"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { stroops } from "@/components/AppHeader";
import { Calculator } from "@/components/Calculator";
import { I, Icon, Info } from "@/components/bits";
import { useRate } from "@/components/useRate";
import { ApiError, WindowBlocked, useWallet } from "@/components/Wallet";
import { formatUsdc } from "@/lib/money";

type Health = { provider: string; simulated: boolean };

export function Withdraw() {
  const w = useWallet();
  const rate = useRate();
  const router = useRouter();
  const initial = useSearchParams().get("amount")?.slice(0, 20) ?? undefined;
  const { refresh } = w;
  const prepared = useRef<{ xdr: string; until: number } | null>(null);
  const typed = useRef<string | undefined>(undefined);
  const amountProps = { initial: typed.current ?? initial, onAmount: (a: string) => void (typed.current = a) };
  const [health, setHealth] = useState<Health | null>(null);
  const [phone, setPhone] = useState("708 374 149");
  const [phoneError, setPhoneError] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [funding, setFunding] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [hello, setHello] = useState("Hello");

  useEffect(() => {
    const h = new Date().getHours();
    setHello(h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening");
    fetch("/api/health").then((r) => (r.ok ? r.json() : null)).then(setHealth).catch(() => {});
  }, []);

  useEffect(() => {
    refresh().catch(() => {}); // the balance may have changed on another screen
  }, [refresh]);

  if (!w.ready) return <div className="col" aria-busy="true" />;
  const via = health ? `${health.provider}, after Stellar confirms` : "M-Pesa sandbox, after Stellar confirms";

  if (!w.session)
    return (
      <div className="col open">
        <h1>Withdraw USDC to <span className="nowrap">M-Pesa</span></h1>
        {w.error && <div className="note err" role="alert"><Info /><span>{w.error}</span></div>}
        <Calculator rate={rate} {...amountProps} cta={w.connecting ? "Connecting…" : "Connect wallet"} busy={w.connecting} always via={via} feeLabel="Fees, simulated 1%" note="Connect to see your balance" onGo={() => w.connect()} />
        <p className="q" style={{ textAlign: "center", fontSize: 14 }}>Stellar Testnet. Test money only.</p>
      </div>
    );

  const spendable = w.account ? stroops(w.account.spendable) : undefined;
  const shown = trimmed(w.account?.spendable);

  async function fund() {
    setError(null);
    setFunding(true);
    try {
      if (!prepared.current || prepared.current.until < Date.now()) prepared.current = { ...(await w.call<{ xdr: string }>("/api/testnet/prepare", { body: {} })), until: Date.now() + 45_000 };
      const signed = await w.sign(prepared.current.xdr);
      prepared.current = null;
      await w.call("/api/testnet/submit", { body: { xdr: signed } });
      await w.refresh();
    } catch (e) {
      if (!(e instanceof WindowBlocked)) prepared.current = null;
      setError((e as Error).message);
    } finally {
      setFunding(false);
    }
  }

  async function go(amount: string) {
    setError(null);
    setPhoneError(undefined);
    setBusy(true);
    try {
      const q = await w.call<{ id: string }>("/api/quotes", { body: { amount } });
      const made = await w.call<{ id: string }>("/api/withdrawals", { body: { quoteId: q.id, phone }, headers: { "Idempotency-Key": q.id } });
      router.push(`/app/w/${made.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "bad_phone") setPhoneError(e.message);
      else setError((e as Error).message);
      w.refresh().catch(() => {});
      setBusy(false);
    }
  }

  return (
    <div className="col">
      <h1 className="hello">{hello}</h1>
      <div className="bal">
        <div>
          <div className="lab"><span>Balance</span><button aria-label={hidden ? "Show balance" : "Hide balance"} onClick={() => setHidden(!hidden)}><Icon d={I.eye} size={16} w={1.8} /></button></div>
          <div className="num">{hidden ? "••••" : shown[0]}<em>{hidden ? "" : shown[1]}</em><small>USDC</small></div>
        </div>
        <button className="glow" onClick={fund} disabled={funding || !w.account}>{funding ? "Getting it…" : "+ Get test USDC"}</button>
      </div>
      <div className="note"><Info /><span><b style={{ fontWeight: 600 }}>Test money only.</b> {health?.simulated ? "Payouts are simulated" : "Payouts go to Safaricom's sandbox"}. No real shillings move.</span></div>
      {(error || w.error) && <div className="note err" role="alert"><Info /><span>{error ?? w.error}</span></div>}
      {w.account && !w.account.trustline && !error && <div className="note"><Info /><span>This wallet has no test USDC yet. Press <b style={{ fontWeight: 600 }}>Get test USDC</b>: you sign once, and it swaps up to 60 test XLM for 25 USDC.</span></div>}
      <Calculator rate={rate} {...amountProps} balance={spendable} busy={busy} cta="Review withdrawal" via={via} feeLabel="Fees, simulated 1%" note={spendable === undefined ? "Checking your balance…" : `${formatUsdc(spendable)} available on Testnet`} phone={{ value: phone, set: (v) => { setPhone(v); setPhoneError(undefined); }, error: phoneError }} onGo={go} />
    </div>
  );
}

/** "25.00" and the faded rest of the seven decimals. */
function trimmed(v?: string): [string, string] {
  if (!v) return ["–.––", ""];
  const s = formatUsdc(stroops(v), 7);
  return [s.slice(0, -5), s.slice(-5)];
}
