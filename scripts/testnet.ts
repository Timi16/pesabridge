/** Runs the API end to end on real Stellar Testnet and writes docs/TESTNET-RUN.md. Needs the app running with the simulator. */
import { writeFileSync } from "node:fs";
import { Account, Asset, Keypair, Memo, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";

const BASE = process.env.BASE ?? "http://localhost:4010";
const H = "https://horizon-testnet.stellar.org";
const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
const me = Keypair.random();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let token = "";
const rows: string[] = [];
let failures = 0;

async function call(path: string, body?: unknown, headers: Record<string, string> = {}, left = 3): Promise<{ status: number; body: any }> {
  const r = await fetch(BASE + path, { method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const out = { status: r.status, body: (await r.json()) as any };
  if (r.status < 500 || path === "/api/testnet/prepare" || left === 0) return out;
  console.log("retrying", path, r.status, out.body.error); // every call here is safe to repeat
  await sleep(2000);
  return call(path, body, headers, left - 1);
}
const sign = (xdr: string) => {
  const t = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
  t.sign(me);
  return t.toXDR();
};
async function check(name: string, ok: boolean, evidence: string) {
  if (!ok) failures++;
  rows.push(`| ${name} | ${ok ? "Pass" : "**FAIL**"} | ${evidence} |`);
  console.log(ok ? "pass" : "FAIL", name, evidence);
}
async function create(phone: string, amount: string) {
  const q = await call("/api/quotes", { amount });
  return (await call("/api/withdrawals", { quoteId: q.body.id, phone }, { "Idempotency-Key": q.body.id })).body;
}
const submit = async (w: any) => (await call(`/api/withdrawals/${w.id}/submit`, { xdr: sign(w.toSign.xdr) })).body;
async function until(id: string, f: (w: any) => boolean, s = 90) {
  for (let i = 0; i < s; i += 2) {
    const w = (await call(`/api/withdrawals/${id}`)).body;
    if (f(w)) return w;
    await sleep(2000);
  }
  return (await call(`/api/withdrawals/${id}`)).body;
}
async function payRaw(amount: string, memo: string, to: string, asset = USDC) {
  const a = (await (await fetch(`${H}/accounts/${me.publicKey()}`)).json()) as any;
  const t = new TransactionBuilder(new Account(me.publicKey(), a.sequence), { fee: "10000", networkPassphrase: Networks.TESTNET, memo: Memo.text(memo) }).addOperation(Operation.payment({ destination: to, asset, amount })).setTimeout(120).build();
  t.sign(me);
  const r = (await (await fetch(`${H}/transactions`, { method: "POST", body: new URLSearchParams({ tx: t.toXDR() }) })).json()) as any;
  if (!r.hash) throw new Error(JSON.stringify(r.extras?.result_codes ?? r));
  return r.hash as string;
}
const link = (h: string | null) => (h ? `[${h.slice(0, 10)}…](https://stellar.expert/explorer/testnet/tx/${h})` : "none");
const sweep = () => call("/api/cron/sweep", {}, { Authorization: `Bearer ${process.env.CRON_SECRET}` });

const ch = await call("/api/auth/challenge", { address: me.publicKey() });
token = (await call("/api/auth/verify", { xdr: sign(ch.body.xdr) })).body.token;
await check("Wallet sign-in", !!token, `wallet ${me.publicKey().slice(0, 8)}…`);
const replay = await call("/api/auth/verify", { xdr: sign(ch.body.xdr) });
await check("Replayed sign-in refused", replay.status === 401, `HTTP ${replay.status}`);

let prep = await call("/api/testnet/prepare", {});
for (let i = 0; i < 12 && prep.status !== 200; i++) {
  console.log("waiting for the Testnet faucet:", prep.status, prep.body.error); // it is sometimes slow or busy
  await sleep(15_000);
  prep = await call("/api/testnet/prepare", {});
}
if (prep.status !== 200) throw new Error(`The Testnet faucet did not fund the wallet: ${prep.body.error}`);
await call("/api/testnet/submit", { xdr: sign(prep.body.xdr) });
const acc = (await call("/api/account")).body;
await check("Testnet USDC balance shown", Number(acc.usdc) === 25, `${acc.usdc} USDC`);

const q = (await call("/api/quotes", { amount: "10" })).body;
await check("Rate and fee retrieved", Number(q.rate) > 80, `1 USDC = ${q.rate} KES from ${q.rateSource}, fee ${q.fee} KES, payout ${q.payoutKes} KES`);
for (const bad of ["1,000", "0.5", "-1", "1e3", "9999"]) {
  const r = await call("/api/quotes", { amount: bad });
  await check(`Amount "${bad}" refused`, r.status === 400, r.body.error);
}

const ok = await create("0712000001", "3");
await check("Request created with unique reference", /^PB-/.test(ok.reference) && ok.status === "Initiated", ok.reference);
const okP = await submit(ok);
await check("Verified on Stellar, not shown as paid", okP.onchain.status === "verified" && okP.status !== "Completed", `${okP.status}, ${link(okP.onchain.hash)}`);
const okC = await until(ok.id, (w) => w.status === "Completed");
await check("Completed after the simulator reports success", okC.status === "Completed", `${okC.reference}, ledger ${okC.onchain.ledger}`);
const again = await submit(ok);
await check("Submitting twice changes nothing", again.onchain.hash === okC.onchain.hash, link(again.onchain.hash));

const fail = await create("0712000010", "2");
await submit(fail);
const failed = await until(fail.id, (w) => w.refund.status === "confirmed");
await check("Failed payout returns the USDC", failed.status === "Failed" && failed.refund.status === "confirmed", `paid ${link(failed.onchain.hash)}, returned ${link(failed.refund.hash)}`);

const exp = await create("0712000022", "1");
await submit(exp);
const expired = await until(exp.id, (w) => w.status === "Expired" && w.refund.status === "confirmed");
await check("Payout reported expired: returned", expired.status === "Expired" && expired.refund.status === "confirmed", link(expired.refund.hash));

const dup = await create("0712000030", "1");
await submit(dup);
const dupC = await until(dup.id, (w) => w.status === "Completed");
await sleep(3000);
const dupE = (await call(`/api/withdrawals/${dup.id}`)).body.events.filter((e: any) => e.message === "Success reported").length;
await check("Duplicate callback processed once", dupC.status === "Completed" && dupE === 1, `${dupE} success event`);

const forged = await create("0712000032", "1");
await submit(forged);
const forgedC = await until(forged.id, (w) => w.status === "Completed");
const direct = await call("/api/webhooks/payout/simulator/not-a-real-token/result", { Result: { ResultCode: 0 } });
await check("Forged callback refused", direct.status === 401 && forgedC.status === "Completed", `HTTP ${direct.status}`);

const wrongAmt = await create("0712000033", "1");
await submit(wrongAmt);
const wa = await until(wrongAmt.id, (w) => !!w.review);
await check("Wrong reported amount goes to review", wa.status === "Processing" && !!wa.review, wa.review);

const open = await create("0712000001", "2");
const h1 = await payRaw("1", open.reference, acc.treasury);
await sleep(6000);
await sweep();
await sleep(8000);
const afterWrong = await until(open.id, (w) => w.events.some((e: any) => /returned/.test(e.message)));
await check("Wrong amount on-chain: not applied, returned, request still open", afterWrong.status === "Initiated" && afterWrong.events.some((e: any) => /returned/.test(e.message)), `payment ${link(h1)}`);
const h2 = await payRaw("2", open.reference, acc.treasury);
await sleep(6000);
await sweep();
const found = await until(open.id, (w) => w.onchain.status === "verified");
await check("Payment found by reference without the app (tab closed)", found.onchain.hash === h2, link(h2));
const h3 = await payRaw("2", open.reference, acc.treasury);
await sleep(6000);
await sweep();
const second = await until(open.id, (w) => w.events.some((e: any) => /duplicate/.test(e.message)));
await check("Second payment with the same reference never counted", second.onchain.hash === h2 && second.events.some((e: any) => /duplicate/.test(e.message)), link(h3));

const can = await create("0712000001", "1");
const c = await call(`/api/withdrawals/${can.id}/cancel`, {});
const late = await call(`/api/withdrawals/${can.id}/submit`, { xdr: sign(can.toSign.xdr) });
await check("Cancelled before sending; cannot be sent after", c.body.status === "Cancelled" && late.status === 409, late.body.error);

const stranger = token;
token = "wrong";
const peek = await call(`/api/withdrawals/${ok.id}`);
token = stranger;
await check("Records need a valid session", peek.status === 401, `HTTP ${peek.status}`);
const list = (await call("/api/withdrawals")).body;
await check("History lists every request", list.length >= 8, `${list.length} requests`);

writeFileSync("docs/TESTNET-RUN.md", `# Testnet run\n\nRun at ${new Date().toISOString()} by \`npm run test:testnet\`. Wallet \`${me.publicKey()}\`, treasury \`${acc.treasury}\`. Payouts by the simulator. Links are public Stellar Testnet records.\n\n| Check | Result | Evidence |\n|---|---|---|\n${rows.join("\n")}\n`);
console.log(failures ? `${failures} FAILED` : `all ${rows.length} passed`);
process.exit(failures ? 1 : 0);
