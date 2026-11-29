import type { HOp, HTx } from "./horizon.ts";
import { normaliseMemo } from "./refs.ts";

export type Expectation = {
  destination: string; assetCode: string; assetIssuer: string; stroops: bigint; memo: string; payer: string; notAfter: number;
};
export type Check = { name: string; ok: boolean; expected: string; actual: string };
export type Verdict = { ok: boolean; checks: Check[]; failed: string | null; credited: bigint; from: string };

export function toStroops(v: string): bigint {
  const [w, f = ""] = v.split(".");
  return BigInt(w!) * 10_000_000n + BigInt(f.padEnd(7, "0").slice(0, 7));
}
export function fromStroops(n: bigint): string {
  return `${n / 10_000_000n}.${(n % 10_000_000n).toString().padStart(7, "0")}`;
}

type Move = { from: string; to: string; code: string; issuer: string; amount: bigint };
const asset = (type: string, code?: string, issuer?: string) => ({ code: type === "native" ? "XLM" : (code ?? ""), issuer: type === "native" ? "" : (issuer ?? "") });

/** Every token movement in the transaction: payments, path payments and contract transfers. */
export function moves(ops: HOp[]): Move[] {
  const out: Move[] = [];
  for (const o of ops) {
    if (o.type === "payment" || o.type === "path_payment_strict_receive" || o.type === "path_payment_strict_send") {
      out.push({ from: o.from, to: o.to, ...asset(o.asset_type, o.asset_code, o.asset_issuer), amount: toStroops(o.amount) });
    } else if (o.type === "invoke_host_function") {
      for (const b of o.asset_balance_changes ?? [])
        if (b.type === "transfer") out.push({ from: b.from, to: b.to, ...asset(b.asset_type, b.asset_code, b.asset_issuer), amount: toStroops(b.amount) });
    }
  }
  return out;
}

/** Net credit of the asset to an account across the whole transaction. */
export function netCredit(ops: HOp[], account: string, code: string, issuer: string): bigint {
  let net = 0n;
  for (const m of moves(ops)) {
    if (m.code !== code || m.issuer !== issuer) continue;
    if (m.to === account) net += m.amount;
    if (m.from === account) net -= m.amount;
  }
  return net;
}

export function verify(e: Expectation, tx: HTx, ops: HOp[]): Verdict {
  const toUs = moves(ops).filter((m) => m.to === e.destination);
  const usdc = toUs.filter((m) => m.code === e.assetCode && m.issuer === e.assetIssuer);
  const credited = netCredit(ops, e.destination, e.assetCode, e.assetIssuer);
  const payers = [...new Set(usdc.map((m) => m.from))];
  const memo = tx.memo_type === "text" ? normaliseMemo(tx.memo ?? "") : "";
  const checks: Check[] = [
    { name: "Transaction succeeded", ok: tx.successful, expected: "successful", actual: tx.successful ? "successful" : "failed" },
    { name: "Paid to the PesaBridge treasury", ok: toUs.length > 0, expected: e.destination, actual: toUs.length ? e.destination : "(someone else)" },
    { name: "Not a payment to itself", ok: !toUs.some((m) => m.from === e.destination), expected: "another account", actual: payers.join(", ") || "none" },
    { name: "USDC from the expected issuer", ok: usdc.length > 0, expected: `${e.assetCode}:${e.assetIssuer}`, actual: toUs.map((m) => `${m.code}${m.issuer ? ":" + m.issuer : ""}`).join(", ") || "none" },
    { name: "Reference matches", ok: memo === e.memo, expected: e.memo, actual: tx.memo_type === "text" ? (tx.memo ?? "") : `(${tx.memo_type})` },
    { name: "Inside the signing window", ok: new Date(tx.created_at).getTime() <= e.notAfter, expected: `by ${new Date(e.notAfter).toISOString()}`, actual: tx.created_at },
    { name: "Exact amount", ok: credited === e.stroops, expected: fromStroops(e.stroops), actual: fromStroops(credited < 0n ? 0n : credited) },
    { name: "Sent by the connected wallet", ok: payers.length === 1 && payers[0] === e.payer, expected: e.payer, actual: payers.join(", ") || "none" },
  ];
  const failed = checks.find((c) => !c.ok)?.name ?? null;
  return { ok: !failed, checks, failed, credited, from: payers[0] ?? tx.source_account };
}
