/** One withdrawal through the real Daraja sandbox. Needs the app running with PAYOUT_PROVIDER=daraja. Prints every answer Daraja sends. */
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import pg from "pg";

const BASE = process.env.BASE ?? "http://localhost:4010";
const WAIT_S = Number(process.env.WAIT_S ?? 300);
const me = Keypair.random();
let token = "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function call(path: string, body?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(BASE + path, { method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const b = (await r.json()) as any;
  if (!r.ok) throw new Error(`${path} ${r.status} ${b.error ?? b.message}`);
  return b;
}
const sign = (xdr: string) => {
  const t = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
  t.sign(me);
  return t.toXDR();
};
const mask = (s: string) => s.replace(/(254|0)7\d{8}/g, "2547••••••••");

token = (await call("/api/auth/verify", { xdr: sign((await call("/api/auth/challenge", { address: me.publicKey() })).xdr) })).token;
await call("/api/testnet/submit", { xdr: sign((await call("/api/testnet/prepare", {})).xdr) });
const q = await call("/api/quotes", { amount: "1" });
console.log("quote: 1 USDC =", q.rate, "KES, payout", q.payoutKes, "KES");
const w = await call("/api/withdrawals", { quoteId: q.id, phone: process.env.DARAJA_TEST_PHONE }, { "Idempotency-Key": q.id });
console.log("reference", w.reference, "wallet", me.publicKey());
await call(`/api/withdrawals/${w.id}/submit`, { xdr: sign(w.toSign.xdr) });

let seen = 0;
let last: any;
for (let t = 0; t < WAIT_S; t += 3) {
  last = await call(`/api/withdrawals/${w.id}`);
  for (const e of last.events.slice(seen)) console.log(`${String(t).padStart(3)}s  [${e.source}] ${mask(e.message)}`);
  seen = last.events.length;
  if (["Completed", "Failed", "Cancelled", "Expired"].includes(last.status) && !["pending", "submitted"].includes(last.refund?.status)) break;
  await sleep(3000);
}
console.log("\nfinal:", JSON.stringify({ status: last.status, onchain: last.onchain, payout: last.payout, refund: last.refund, review: last.review, error: last.error }, (k, v) => (typeof v === "string" ? mask(v) : v), 1));
const c = new pg.Client({ connectionString: process.env.DATABASE_URL!.replace("sslmode=require", "sslmode=verify-full") });
await c.connect();
for (const r of (await c.query("SELECT accepted, reason, body, created_at FROM provider_events WHERE reference=$1 ORDER BY created_at", [w.reference])).rows)
  console.log("\ncallback", r.created_at.toISOString(), r.accepted ? "accepted" : "refused", r.reason, "\n" + mask(typeof r.body === "string" ? r.body : JSON.stringify(r.body, null, 1)));
await c.end();
