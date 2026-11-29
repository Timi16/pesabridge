"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatUsdc } from "@/lib/money";
import { I, Icon, Logo } from "./bits";
import { useWallet } from "./Wallet";

export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
export const stroops = (v: string) => BigInt(v.replace(".", ""));
const Face = ({ s }: { s: number }) => (
  <svg width={s} height={s} viewBox="0 0 30 30" aria-hidden="true"><circle cx="15" cy="15" r="15" fill="#1A1A1B" /><path d="M0 15A15 15 0 0 1 30 15C24 11 18 19 12 15C8 12 4 13 0 15Z" fill="#55555A" /><path d="M10 19Q15 24 20 19" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" /></svg>
);

export function AppHeader() {
  const path = usePathname();
  const { session, account, connect, connecting, disconnect, ready } = useWallet();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", out);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const activity = path.startsWith("/app/activity") || path.startsWith("/app/w/");

  return (
    <header className="app-head">
      <div>
        <Link href="/" className="brand" aria-label="PesaBridge home"><Logo size="30px" gap="#fff" /><span className="hide-s">PesaBridge</span></Link>
        <nav aria-label="App">
          <Link href="/app" aria-current={activity ? undefined : "page"}><Icon d={I.swap} size={16} />Withdraw</Link>
          <Link href="/app/activity" aria-current={activity ? "page" : undefined}><Icon d={I.clock} size={16} />Activity</Link>
        </nav>
        <div className="right" ref={box}>
          {!ready ? null : !session ? (
            <button className="pill" onClick={connect} disabled={connecting}>{connecting ? "Connecting…" : <>Connect<span className="hide-s"> wallet</span></>}</button>
          ) : (
            <>
              <button className="acct" aria-expanded={open} aria-label={`Wallet ${short(session.wallet)}`} onClick={() => setOpen(!open)}><Face s={30} /><span className="hide-s">{short(session.wallet)}</span></button>
              {open && (
                <div className="menu">
                  <div style={{ flexDirection: "row", alignItems: "center" }}><Face s={38} /><div><b style={{ fontWeight: 600 }}>Your wallet</b><div className="q small">Stellar Testnet</div></div></div>
                  <div><span className="q small">Available</span><span className="big">{account ? formatUsdc(stroops(account.spendable)) : "…"} <small>USDC</small></span><Link className="out" href="/app">Withdraw to M-Pesa</Link></div>
                  <div>
                    <span className="q small">Wallet address</span>
                    <div className="addr"><span>{session.wallet.slice(0, 18)}…</span><button aria-label="Copy address" onClick={() => navigator.clipboard.writeText(session.wallet).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}><Icon d={copied ? I.check : I.copy} size={15} /></button></div>
                  </div>
                  <div><a className="item" href={`https://stellar.expert/explorer/testnet/account/${session.wallet}`} target="_blank" rel="noreferrer">View on explorer</a><button className="item" onClick={disconnect}>Disconnect</button></div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </header>
  );
}
