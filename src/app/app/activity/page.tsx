"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useLive } from "@/components/useLive";
import { I, Icon, Info } from "@/components/bits";
import { useWallet } from "@/components/Wallet";
import type { WithdrawalSummary as S } from "@/server/withdrawals";

const STATUSES = ["Initiated", "Pending", "Processing", "Completed", "Failed", "Expired", "Cancelled"];
const ICON: Record<string, string> = { Initiated: I.right, Pending: I.clock, Processing: I.clock, Completed: I.check, Failed: I.cross, Expired: I.glass, Cancelled: I.minus };
const CHAIN: Record<string, string> = { none: "not sent", submitted: "checking", rejected: "not accepted", failed: "failed", verified: "verified" };
const PAY: Record<string, string> = { none: "not requested", queued: "being requested", requested: "waiting", processing: "in progress", succeeded: "reported paid", failed: "reported failed", expired: "reported expired", cancelled: "reported cancelled", review: "no result yet" };
const note = (w: S) =>
  w.refund.status === "confirmed" ? "USDC returned" : w.review ? "Under review" : w.status === "Completed" ? "No real KES moved" : w.status === "Initiated" ? "Waiting for you to sign" : w.onchain.status === "none" && w.status !== "Pending" ? "USDC stayed with you" : "";
const when = (d: string | null) => (d ? new Date(d).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) : "");

export default function Activity() {
  const { session, ready, call, connect } = useWallet();
  const [rows, set] = useState<S[] | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [bump, setBump] = useState(0);
  const live = useLive(null, () => setBump((n) => n + 1));
  useEffect(() => {
    if (!session) return set(null);
    let alive = true;
    const load = () => void (!document.hidden && call<S[]>(`/api/withdrawals${filter ? `?status=${filter}` : ""}`).then((r) => alive && (set(r), setError(null)), (e) => alive && setError(e.message)));
    load();
    document.addEventListener("visibilitychange", load); // catch up when the tab is opened again
    const t = setInterval(load, live ? 30_000 : 8000);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", load);
    };
  }, [session, call, filter, live, bump]);
  if (!ready) return <div className="col wide" aria-busy="true" />;
  return (
    <div className="col wide">
      <div className="head-row">
        <h1>Activity</h1>
        {session && <select aria-label="Filter by status" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>}
      </div>
      {error && <div className="note err" role="alert"><Info /><span>{error}</span></div>}
      {!session ? (
        <div className="list"><div className="empty"><p>Connect your wallet to see your withdrawals.</p><button className="pill" onClick={connect}>Connect wallet</button></div></div>
      ) : rows && rows.length === 0 ? (
        <div className="list"><div className="empty"><p>{filter ? `Nothing is ${filter.toLowerCase()}.` : "No withdrawals yet."}</p>{!filter && <Link className="pill" href="/app">Withdraw USDC</Link>}</div></div>
      ) : (
        rows && (
          <ul className="list">
            {rows.map((w) => (
              <li key={w.id}>
                <Link href={`/app/w/${w.id}`}>
                  <i><Icon d={ICON[w.status]!} size={19} /></i>
                  <span className="mid">
                    <span style={{ alignItems: "center" }}><b>{w.status}</b><span>{note(w)}</span></span>
                    <span><span>Stellar: {CHAIN[w.onchain.status]}</span><span>Payout: {PAY[w.payout.status]}</span></span>
                    <span><span style={{ fontFamily: "var(--mono)" }}>{w.reference}</span><span>{when(w.createdAt)}</span></span>
                  </span>
                  <span className="end"><b>{w.amount} USDC</b><span style={{ fontSize: 14 }}>{w.status === "Completed" ? "" : "≈ "}{w.payoutKes} KES</span><span>fee {w.fee}</span></span>
                </Link>
              </li>
            ))}
          </ul>
        )
      )}
      {session && <p className="q" style={{ fontSize: 14 }}>Stellar results are verified by us. Payout results are what the sandbox or simulator reported.</p>}
    </div>
  );
}
