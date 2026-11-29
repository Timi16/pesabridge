"use client";
import { useId, useState } from "react";
import { formatCents, formatUsdc, group, parseRate, parseUsdc, payoutLimitError, quote } from "@/lib/money";
import { I, Icon, Kenya, Usdc } from "./bits";
import type { LiveRate } from "./useRate";

type Props = {
  rate: LiveRate | null | false;
  cta: string;
  via: string;
  feeLabel: string;
  note: string;
  initial?: string;
  /** Told about every edit, so the amount survives connecting. */
  onAmount?: (amount: string) => void;
  /** Spendable balance in stroops; undefined when no wallet is connected. */
  balance?: bigint;
  phone?: { value: string; set: (v: string) => void; error?: string };
  busy?: boolean;
  /** Runs even with no amount problems; gets the typed amount. */
  onGo: (amount: string) => void;
  /** Let the button work before an amount is valid (for "Connect wallet"). */
  always?: boolean;
};

export function Calculator(p: Props) {
  const id = useId();
  const [amount, setAmount] = useState(p.initial ?? "10.00");
  const [open, setOpen] = useState(false);
  const parsed = parseUsdc(amount);
  const r = p.rate ? parseRate(p.rate.rate) : null;
  const q = parsed.ok && r ? quote(parsed.stroops, r) : null;
  let error: string | null = null;
  if (!parsed.ok) error = parsed.error;
  else if (p.balance !== undefined && parsed.stroops > p.balance) error = `You have ${formatUsdc(p.balance)} USDC available`;
  else if (p.rate === false) error = "The exchange rate is unavailable right now";
  else if (q) error = payoutLimitError(q.payoutKes);
  const ok = !error && !!q;
  const payout = q && parsed.ok ? group(q.payoutKes) : "0";
  const soft = amount.trim() === "";

  return (
    <form
      className="calc"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok || p.always) p.onGo(amount.trim());
      }}
    >
      <div className="chip" title={p.rate ? `${p.rate.source}, ${new Date(p.rate.fetchedAt).toLocaleTimeString()}` : undefined}>
        <span className="q"><Icon d={I.lock} size={13} /></span>
        <span>{p.rate ? `1 USDC = ${Number(p.rate.rate).toFixed(2)} KES` : p.rate === null ? "Getting the rate…" : "Rate unavailable"}</span>
      </div>
      <div>
        <label htmlFor={id + "a"} className="q">You send exactly</label>
        <div className="amt">
          <span className="cur"><Usdc size={24} />USDC</span>
          <input id={id + "a"} className={amount.length > 9 ? "long" : ""} type="text" inputMode="decimal" autoComplete="off" value={amount} maxLength={20} onChange={(e) => {
            setAmount(e.target.value);
            p.onAmount?.(e.target.value);
          }} aria-describedby={id + "h"} aria-invalid={!!error && !soft} />
        </div>
        <p id={id + "h"} className={error && !soft && !(p.always && p.rate === null) ? "help bad" : "help"} role="status">{error ?? p.note}</p>
      </div>
      <hr />
      <div>
        <span className="q">Recipient gets about</span>
        <div className="amt">
          <span className="cur"><Kenya size={24} />KES</span>
          <output className={`${ok ? "" : "off"} ${payout.length > 9 ? "long" : ""}`} aria-live="polite">{ok ? payout : "0"}</output>
        </div>
      </div>
      {p.phone && (
        <div>
          <label htmlFor={id + "p"} className="q">M-Pesa number</label>
          <div className="phone">
            <span className="q">+254</span>
            <input id={id + "p"} type="tel" inputMode="tel" autoComplete="off" placeholder="708 374 149" value={p.phone.value} onChange={(e) => p.phone!.set(e.target.value)} aria-invalid={!!p.phone.error} aria-describedby={id + "pe"} />
          </div>
          <p id={id + "pe"} className={p.phone.error ? "help bad" : "help"} role="status">{p.phone.error ?? "Use a test number. No real phone is paid."}</p>
        </div>
      )}
      <hr />
      <div className="fact"><i><Icon d={I.bolt} size={16} w={1.8} /></i><div><span className="q small">Paid through</span><b>{p.via}</b></div></div>
      <div className="fact">
        <i><Icon d={I.bill} size={16} w={1.8} /></i>
        <div><span className="q small">{p.feeLabel}</span><b>Already taken off</b></div>
        <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{ok ? formatCents(q.feeCents) : "0.00"} KES</button>
      </div>
      {open && (
        <div className="break">
          <div><span>Before fees</span><span>{ok ? formatCents(q.grossCents) : "0.00"} KES</span></div>
          <div><span>{p.feeLabel}</span><span>− {ok ? formatCents(q.feeCents) : "0.00"} KES</span></div>
          <div><span>Rounded to whole shillings</span><span>− {ok ? formatCents(q.roundingCents) : "0.00"} KES</span></div>
          <div><span>Stellar network fee, in XLM</span><span>up to 0.001</span></div>
        </div>
      )}
      <button className="btn round" disabled={p.busy || (!ok && !p.always)}>{p.busy ? "One moment…" : p.cta}</button>
    </form>
  );
}
