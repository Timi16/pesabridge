"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bad, Dashed, I, Icon, Info, Kenya, Ring, Solid, Usdc } from "@/components/bits";
import { useLive } from "@/components/useLive";
import { useWallet } from "@/components/Wallet";
import type { WithdrawalDetail as W } from "@/server/withdrawals";

const time = (d: string | null) => (d ? new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "");
const clock = (d: string | null) => (d ? new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "");
const explorer = (h: string) => `https://stellar.expert/explorer/testnet/tx/${h}`;
const settled = (w: W) => (w.status === "Completed" || w.status === "Cancelled" || w.status === "Expired" || w.status === "Failed") && !["pending", "submitted"].includes(w.refund.status);

export function Track({ id }: { id: string }) {
  const { session, ready, call, connect, sign, refresh } = useWallet();
  const router = useRouter();
  const [w, set] = useState<W | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(0);
  const [, tick] = useState(0);
  const [round, setRound] = useState(0);
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const v = await call<W>(`/api/withdrawals/${id}`);
      if (!busyRef.current) set(v);
      setChecked(Date.now());
      return v;
    } catch (e) {
      if ((e as any).status === 404) setMissing(true);
      return null;
    }
  }, [call, id]);

  const live = useLive(id, () => void load());
  useEffect(() => {
    if (!session) return;
    let alive = true, t: ReturnType<typeof setTimeout>;
    const loop = async () => {
      const v = document.hidden ? null : await load();
      if (alive && !(v && settled(v))) t = setTimeout(loop, v?.status === "Initiated" ? 8000 : live ? 5000 : 2500);
    };
    loop();
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [session, load, round, live]);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (w && settled(w)) refresh().catch(() => {});
  }, [w, refresh]);

  if (!ready) return <div className="col" aria-busy="true" />;
  if (!session) return <div className="col"><div className="empty"><p>Connect the wallet that made this withdrawal.</p><button className="pill" onClick={connect}>Connect wallet</button></div></div>;
  if (missing) return <div className="col"><div className="empty"><p>There is no withdrawal here for this wallet.</p><Link className="pill" href="/app/activity">Go to Activity</Link></div></div>;
  if (!w) return <div className="col" aria-busy="true"><p className="q">Loading…</p></div>;

  const act = async (fn: () => Promise<W | void>) => {
    setError(null);
    setBusy(true);
    busyRef.current = true;
    try {
      const v = await fn();
      if (v) set(v);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const send = () =>
    act(async () => {
      const cur = w.onchain.status === "rejected" ? await call<W>(`/api/withdrawals/${id}/rebuild`, { body: {} }) : w;
      const signed = await sign(cur.toSign!.xdr);
      const v = await call<W>(`/api/withdrawals/${id}/submit`, { body: { xdr: signed } });
      setRound((n) => n + 1); // start polling quickly again
      return v;
    });
  const change = () =>
    act(async () => {
      await call(`/api/withdrawals/${id}/cancel`, { body: {} });
      router.push(`/app?amount=${encodeURIComponent(w.amount)}`);
    });

  if (w.status === "Initiated") {
    return (
      <div className="col" style={{ gap: 20 }}>
        <button className="back" onClick={change} disabled={busy}><Icon d={I.left} size={16} />Change details</button>
        <h1 style={{ fontSize: 34 }}>Check it, then sign</h1>
        <div className="sheet">
          <div className="pair"><Usdc size={44} /><div><span className="q small">You send</span><b>{w.amount} USDC</b></div></div>
          <div className="pair"><Kenya size={44} /><div><span className="q small">Recipient gets about</span><b>{w.payoutKes} KES</b></div></div>
          <hr />
          <dl>
            <div><dt>M-Pesa number</dt><dd>{w.phoneFull.replace(/^(\d{4})(\d{3})(\d{3})$/, "$1 $2 $3")}</dd></div>
            <div><dt>Rate, {w.rateSource}</dt><dd>{Number(w.rate).toFixed(4).replace(/0{1,2}$/, "")} KES</dd></div>
            <div><dt>Payout fee, simulated 1%</dt><dd>{w.fee} KES</dd></div>
            <div><dt>Rounded to whole shillings</dt><dd>{w.rounding} KES</dd></div>
            <div><dt>Stellar network fee</dt><dd>up to 0.001 XLM</dd></div>
            <div><dt>Reference</dt><dd className="ref" style={{ color: "inherit" }}>{w.reference}</dd></div>
            <div><dt>Goes to</dt><dd className="ref" style={{ color: "inherit" }}>{w.treasury.slice(0, 6)}…{w.treasury.slice(-6)}</dd></div>
          </dl>
        </div>
        {(error || w.error) && <div className="note err" role="alert"><Info /><span>{error ?? w.error}</span></div>}
        <div className="note"><Icon d={I.back} /><span>If the payout fails, we return the {w.amount} USDC to this wallet on Testnet.</span></div>
        <button className="btn round" onClick={send} disabled={busy}>{busy ? "Waiting for your wallet…" : w.onchain.status === "rejected" ? "Sign again" : "Sign and send"}</button>
        <p className="q" style={{ textAlign: "center", fontSize: 14 }}>Sign before {clock(w.expiresAt)}. After that, nothing can be sent.</p>
      </div>
    );
  }

  const title = w.status === "Failed" ? (w.payout.status === "failed" ? "Payout failed" : "Payment failed") : w.payout.status === "review" ? "Still processing" : w.status;
  const chain = w.events.filter((e) => e.message === "You signed" || (e.source === "stellar" && !/returned|not applied|could not be returned/.test(e.message)));
  const pay = w.events.filter((e) => e.source === "provider" || e.source === "simulator");
  const ago = checked ? Math.max(0, Math.round((Date.now() - checked) / 1000)) : 0;
  const verified = w.onchain.status === "verified";
  const p = w.payout.status;
  const payBadge = p === "succeeded" ? "Reported" : p === "failed" ? "Failed" : p === "expired" ? "Expired" : p === "cancelled" ? "Cancelled" : p === "review" ? "In review" : p === "none" ? "Not requested" : "Waiting";

  return (
    <div className="col" style={{ gap: 20 }}>
      <div><span className="ref">{w.reference}</span><h1>{title}</h1></div>
      {w.status === "Completed" ? (
        <div className="where"><span>What this means</span><b>Stellar proves the USDC. The {w.payout.simulated ? "simulator" : "sandbox"} says it paid.</b></div>
      ) : (
        <div className="where"><span>Where your USDC is now</span><b>{w.whereIsUsdc}</b></div>
      )}
      {error && <div className="note err" role="alert"><Info /><span>{error}</span></div>}

      <section className="lane">
        <header><Usdc size={36} /><div><b>{w.amount} USDC</b><span className="q small">{w.onchain.layer}</span></div><span className={verified ? "badge solid" : "badge"}>{verified ? "Verified" : w.onchain.status === "failed" ? "Failed" : w.status === "Pending" ? "Checking" : "Not sent"}</span></header>
        <ol>
          {chain.map((e, i) => <li key={i}>{/failed|Not accepted/.test(e.message) ? <Bad /> : <Solid />}<span>{e.message}</span><time>{time(e.at)}</time></li>)}
          {w.status === "Pending" && <li><Ring /><span>Waiting for Stellar</span><time>checked {ago}s ago</time></li>}
        </ol>
        {w.onchain.hash && <a href={explorer(w.onchain.hash)} target="_blank" rel="noreferrer">See it on the Stellar explorer</a>}
        {w.onchain.hash && <p className="ref" style={{ overflowWrap: "anywhere", fontSize: 12 }}>{w.onchain.hash}</p>}
        {w.checks && <details className="checks"><summary>The eight checks</summary><ol>{w.checks.map((c: any) => <li key={c.name}>{c.ok ? <Solid /> : <Bad />}<span>{c.name}<br /><small className="q" style={{ overflowWrap: "anywhere" }}>{c.actual}</small></span></li>)}</ol></details>}
      </section>

      <section className="lane rep">
        <header><Kenya size={36} /><div><b>{p === "succeeded" ? "" : "≈ "}{w.payoutKes} KES</b><span className="q small">{w.payout.layer}, {w.phone}</span></div><span className={p === "failed" || p === "expired" || p === "cancelled" ? "badge fail" : "badge"}>{payBadge}</span></header>
        <ol>
          {pay.map((e, i) => <li key={i}>{/^(Failure|Expired|Cancelled|Conflict)/.test(e.message) ? <Bad /> : <Dashed />}<span>{e.message}</span><time>{time(e.at)}</time></li>)}
          {p === "queued" && <li><Ring /><span>Asking for the payout</span><time /></li>}
          {(p === "requested" || p === "processing" || p === "review") && <li><Ring /><span>{p === "review" ? "No result we can accept yet" : "Waiting for a result"}</span><time>checked {ago}s ago</time></li>}
          {p === "none" && <li><Icon d={I.minus} size={20} /><span>Nothing was requested</span></li>}
        </ol>
        {w.payout.receipt && <p className="small q">{w.payout.simulated ? "Simulated" : "Sandbox"} receipt <span className="ref">{w.payout.receipt}</span></p>}
        <p className="small q">{w.payout.simulated ? "Simulated. " : "Reported by the payout sandbox. "}No real shillings move.</p>
      </section>

      {w.refund.status !== "none" && (
        <section className="lane">
          <header>
            <span style={{ width: 36, height: 36, borderRadius: "50%", background: "#1A1A1B", color: "#fff", display: "grid", placeItems: "center" }}><Icon d={I.back} size={18} /></span>
            <div><b>{w.amount} USDC {w.refund.status === "confirmed" ? "returned" : w.refund.status === "failed" ? "not returned yet" : "being returned"}</b><span className="q small">Stellar Testnet</span></div>
            <span className={w.refund.status === "confirmed" ? "badge solid" : "badge"}>{w.refund.status === "confirmed" ? "Verified" : w.refund.status === "failed" ? "In review" : "Waiting"}</span>
          </header>
          {w.refund.hash && <a href={explorer(w.refund.hash)} target="_blank" rel="noreferrer">See the return on the explorer</a>}
        </section>
      )}

      {w.error && <div className="note"><Info /><span>{w.error}</span></div>}
      {w.review && <div className="note"><Info /><span><b style={{ fontWeight: 600 }}>In review.</b> {w.review}. {w.refund.status === "none" && "The payout may still go through, and refunding now could pay you twice. "}You do not need to do anything.</span></div>}

      <div className="noprint" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {w.status === "Completed" && <button className="btn round" onClick={() => window.print()}>Print test receipt</button>}
        {settled(w) && <Link className={w.status === "Completed" ? "btn round ghost" : "btn round"} href="/app">{w.status === "Completed" ? "Withdraw again" : "Try again with a new rate"}</Link>}
        {!settled(w) && <p className="q" style={{ fontSize: 14 }}>You can close this page. It carries on and shows up in Activity.</p>}
      </div>
    </div>
  );
}
