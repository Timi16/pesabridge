import { db } from "../db.ts";
import { deps } from "../deps.ts";
import { newToken } from "../refs.ts";
import { parseDaraja } from "./daraja.ts";
import type { CreateResult, PayoutProvider, PayoutRequest } from "./types.ts";

/**
 * A test stand-in for a payout provider. It moves no money. It speaks Daraja's result format and delivers real
 * HTTP callbacks, so the callback path is exercised. The outcome is chosen by the last six digits of the phone.
 */
type Step = { afterMs: number; kind: "ok" | "fail" | "status" | "forged"; code?: string; desc?: string; status?: string };

const OK: Step = { afterMs: 5_000, kind: "ok" };
export const SCENARIOS: Record<string, { label: string; steps: Step[] }> = {
  "000001": { label: "Success", steps: [OK] },
  "000010": { label: "Failed, payout account short", steps: [{ afterMs: 5_000, kind: "fail", code: "1", desc: "The balance is insufficient for the transaction." }] },
  "000011": { label: "Failed, number not registered", steps: [{ afterMs: 5_000, kind: "fail", code: "2040", desc: "Credit Party customer type can't be supported." }] },
  "000012": { label: "Failed, above limit", steps: [{ afterMs: 5_000, kind: "fail", code: "3", desc: "Declined due to limit rule." }] },
  "000013": { label: "Cancelled", steps: [{ afterMs: 5_000, kind: "status", status: "Cancelled" }] },
  "000020": { label: "Never answers", steps: [] },
  "000021": { label: "Success after 60 seconds", steps: [{ afterMs: 60_000, kind: "ok" }] },
  "000022": { label: "Expired", steps: [{ afterMs: 5_000, kind: "status", status: "Expired" }] },
  "000030": { label: "Duplicate callback", steps: [OK, { afterMs: 5_500, kind: "ok" }] },
  "000031": { label: "Out-of-order callback", steps: [OK, { afterMs: 6_000, kind: "status", status: "Processing" }] },
  "000032": { label: "Forged callback first", steps: [{ afterMs: 2_000, kind: "forged" }, { afterMs: 7_000, kind: "ok" }] },
  "000033": { label: "Wrong amount reported", steps: [{ afterMs: 5_000, kind: "ok", code: "amount" }] },
};

const stepsFor = (phone: string) => (SCENARIOS[phone.slice(-6)] ?? SCENARIOS["000001"]!).steps;

function bodyFor(s: Step, reference: string, conv: string, amount: string) {
  const Result: any = { ResultType: 0, OriginatorConversationID: reference, ConversationID: conv, TransactionID: "SIM" + reference.slice(3) };
  if (s.kind === "status") return { Result: { ...Result, ResultCode: 0, ResultDesc: "Status", ResultParameters: { ResultParameter: [{ Key: "TransactionStatus", Value: s.status }] } } };
  if (s.kind === "fail") return { Result: { ...Result, ResultCode: s.code, ResultDesc: s.desc } };
  const value = s.code === "amount" ? Number(amount) + 1 : Number(amount);
  return {
    Result: {
      ...Result, ResultCode: 0, ResultDesc: "The service request is processed successfully.",
      ResultParameters: { ResultParameter: [{ Key: "TransactionAmount", Value: value }, { Key: "TransactionReceipt", Value: "SIM" + reference.slice(3) }] },
    },
  };
}

export const simulator: PayoutProvider = {
  id: "simulator",
  label: "M-Pesa, simulator",
  source: "simulator",
  async create(r: PayoutRequest): Promise<CreateResult> {
    const d = await db();
    const conv = "SIM_" + newToken().slice(0, 16);
    const ins = await d.query(
      "INSERT INTO sim_payouts (reference, phone, amount, conversation_id, callback_url, created_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING reference",
      [r.reference, r.phone, r.payoutKes, conv, r.callbackBase, new Date(deps.now())],
    );
    return ins.length ? { kind: "accepted", providerRef: conv } : { kind: "duplicate" };
  },
  async chase() {
    return null;
  },
  parse: parseDaraja,
};

/** Deliver any callbacks that are now due. Called on every pass; each step is claimed once. */
export async function deliverDue(reference: string): Promise<void> {
  const d = await db();
  for (;;) {
    const [p] = await d.query("SELECT * FROM sim_payouts WHERE reference=$1", [reference]);
    if (!p) return;
    const step = stepsFor(p.phone)[p.sent];
    if (!step || deps.now() - new Date(p.created_at).getTime() < step.afterMs) return;
    const claimed = await d.query("UPDATE sim_payouts SET sent = sent + 1 WHERE reference=$1 AND sent=$2 RETURNING reference", [reference, p.sent]);
    if (!claimed.length) continue;
    const url = step.kind === "forged" ? p.callback_url.replace(/[^/]+$/, "forged-token") : p.callback_url;
    const ok = await deps
      .fetch(`${url}/result`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyFor(step, reference, p.conversation_id, p.amount)), signal: AbortSignal.timeout(8_000),
      })
      .then((r) => r.status < 500, () => false);
    if (!ok) {
      await d.query("UPDATE sim_payouts SET sent=$2 WHERE reference=$1 AND sent=$3", [reference, p.sent, p.sent + 1]);
      return;
    }
  }
}
