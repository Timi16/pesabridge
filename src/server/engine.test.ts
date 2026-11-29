import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { Account, Asset, Keypair, Memo, Operation, TransactionBuilder } from "@stellar/stellar-sdk";

const treasury = Keypair.random();
process.env.TREASURY_SECRET = treasury.secret();
process.env.AUTH_SIGNING_SECRET = Keypair.random().secret();
process.env.CRON_SECRET = "test";
process.env.PAYOUT_PROVIDER = "simulator";
process.env.PUBLIC_URL = "http://test.local";
process.env.REFUND_HOLD_MS = "8000";

const { embedded, migrate, postgres, setDbForTests, db } = await import("./db.ts");
const { deps } = await import("./deps.ts");
const { advance, handleCallback, ingest, sweep } = await import("./engine.ts");
const { createChallenge, requireWallet, verifyChallenge } = await import("./auth.ts");
const { cancelWithdrawal, createQuote, createWithdrawal, getWithdrawal, listWithdrawals, rebuildWithdrawal, submitWithdrawal } = await import("./withdrawals.ts");
const { PASSPHRASE, USDC_CODE, USDC_ISSUER } = await import("./env.ts");
const { hex } = await import("./stellar.ts");

const user = Keypair.random();
const stranger = Keypair.random();

/* A tiny Stellar. */
let now = 0;
let ledger = 1000;
let txs = new Map<string, { tx: any; ops: any[] }>();
let treasuryPayments: any[] = [];
let mode: "ok" | "timeout-landed" | "timeout-lost" | "bad_seq" | "fail" | "down" = "ok";
let usdc = "100.0000000";
let refundMode: "ok" | "no_trust" | "lost" = "ok";
let submitted = 0;

const op = (o: any) => ({ id: String(Math.random()), transaction_successful: true, ...o });
const token = (type = "payment", extra: any = {}) => op({ type, asset_type: "credit_alphanum4", asset_code: USDC_CODE, asset_issuer: USDC_ISSUER, from: user.publicKey(), to: treasury.publicKey(), amount: "10.0000000", ...extra });

function land(hash: string, memo: string | null, ops: any[], opts: { ok?: boolean; at?: number; memoType?: string; source?: string; extra?: any } = {}) {
  ledger++;
  const tx = { hash, successful: opts.ok ?? true, ledger, created_at: new Date(opts.at ?? now).toISOString(), memo_type: memo === null ? "none" : (opts.memoType ?? "text"), memo: memo ?? undefined, source_account: opts.source ?? user.publicKey(), fee_account: user.publicKey(), ...opts.extra };
  txs.set(hash, { tx, ops });
  for (const o of ops) if (o.to === treasury.publicKey()) treasuryPayments.push({ ...o, transaction_hash: hash, paging_token: String((BigInt(ledger) << 32n) + BigInt(treasuryPayments.length)) });
  return hash;
}
const fakeHash = () => randomBytes(32).toString("hex");

function landXdr(xdr: string, ok = true) {
  const t: any = TransactionBuilder.fromXDR(xdr, PASSPHRASE);
  const h = hex(t.hash());
  const o = t.operations[0];
  const memo = Buffer.from(t.memo.value).toString();
  land(h, memo, [token("payment", { from: t.source, to: o.destination, amount: o.amount, transaction_successful: ok })], { ok, source: t.source });
  return h;
}

deps.now = () => now;
deps.rate = async () => ({ rate: "130.1200", source: "Test", fetchedAt: new Date(now).toISOString() });
deps.fetch = (async (url: string, init: any) => {
  const m = /\/api\/webhooks\/payout\/(\w+)\/([^/]+)\/(\w+)$/.exec(String(url))!;
  const r = await handleCallback(m[1]!, m[2]!, m[3]!, init.body);
  return { status: r.status, ok: r.status < 400 };
}) as any;
const down = () => {
  if (mode === "down") throw new Error("down");
};
deps.horizon = {
  root: async () => ({ network_passphrase: PASSPHRASE, history_latest_ledger: ledger }),
  account: async (id: string) =>
    ({ id, sequence: "100", subentry_count: 1, num_sponsoring: 0, num_sponsored: 0, thresholds: { low_threshold: 0, med_threshold: 0, high_threshold: 0 }, signers: [{ key: id, weight: 1, type: "ed25519_public_key" }],
      balances: [{ asset_type: "credit_alphanum4", asset_code: USDC_CODE, asset_issuer: USDC_ISSUER, balance: usdc, is_authorized: true }, { asset_type: "native", balance: "100.0000000" }] }) as any,
  tx: async (h: string) => (down(), txs.get(h)?.tx ?? null),
  ops: async (h: string) => txs.get(h)?.ops ?? [],
  latestClose: async () => (down(), now),
  payments: async (_: string, c: string) => treasuryPayments.filter((p) => BigInt(p.paging_token) > BigInt(c)),
  submit: async (xdr: string) => {
    submitted++;
    const t: any = TransactionBuilder.fromXDR(xdr, PASSPHRASE);
    const h = hex(t.hash());
    if (txs.has(h)) return { kind: "ok", hash: h };
    if (t.source === treasury.publicKey()) {
      if (refundMode === "no_trust") return landXdr(xdr, false), { kind: "rejected", codes: ["tx_failed", "op_no_trust"] };
      if (refundMode === "lost") return { kind: "unknown" };
      return { kind: "ok", hash: landXdr(xdr) };
    }
    if (mode === "bad_seq") return { kind: "rejected", codes: ["tx_bad_seq"] };
    if (mode === "fail") return landXdr(xdr, false), { kind: "rejected", codes: ["tx_failed", "op_underfunded"] };
    if (mode === "timeout-lost" || mode === "down") return { kind: "unknown" };
    if (mode === "timeout-landed") return landXdr(xdr), { kind: "unknown" };
    return { kind: "ok", hash: landXdr(xdr) };
  },
} as any;

before(async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) await migrate(url);
  setDbForTests(url ? await postgres(url) : await embedded());
});
beforeEach(async () => {
  const d = await db();
  await d.query("TRUNCATE quotes, withdrawals, deposits, refunds, provider_events, withdrawal_events, challenges, sessions, kv, leases, sim_payouts CASCADE");
  now = Date.parse("2026-11-29T08:00:00Z");
  txs = new Map();
  treasuryPayments = [];
  mode = "ok";
  refundMode = "ok";
  usdc = "100.0000000";
  submitted = 0;
});
after(() => setTimeout(() => process.exit(), 50).unref());

let n = 0;
const key = () => `key-${++n}-abcdefgh`;
async function create(phone = "0712000001", amount = "10") {
  const q = await createQuote(user.publicKey(), amount);
  return createWithdrawal(user.publicKey(), { quoteId: q.id, phone }, key());
}
const sign = (xdr: string, k = user) => {
  const t = TransactionBuilder.fromXDR(xdr, PASSPHRASE);
  t.sign(k);
  return t.toXDR();
};
const pay = (w: any) => submitWithdrawal(user.publicKey(), w.id, sign(w.toSign.xdr));
const look = (id: string) => getWithdrawal(user.publicKey(), id);
const wait = (ms: number) => void (now += ms);
const count = async (t: string, where = "true") => (await (await db()).query(`SELECT count(*)::int AS n FROM ${t} WHERE ${where}`))[0]!.n;
async function run(phone: string, ms = 6000) {
  const w = await create(phone);
  await pay(w);
  await look(w.id);
  wait(ms);
  return look(w.id);
}
const rejects = (p: Promise<unknown>, code: string) => assert.rejects(p, (e: any) => (assert.equal(e.code, code), true));

test("happy path: chain verified, then payout reported, then Completed", async () => {
  const w = await create();
  assert.match(w.reference, /^PB-[0-9A-HJKMNP-TV-Z]{10}$/);
  assert.equal(w.status, "Initiated");
  const p = await pay(w);
  assert.equal(p.status, "Processing");
  assert.equal(p.onchain.status, "verified");
  assert.notEqual(p.payout.status, "succeeded");
  assert.equal(p.checks.length, 8);
  wait(5500);
  const c = await look(w.id);
  assert.equal(c.status, "Completed");
  assert.equal(c.payout.status, "succeeded");
  assert.equal(c.payoutKes, "1,288");
  assert.ok(c.onchain.hash && c.payout.receipt);
  assert.ok(!JSON.stringify(await listWithdrawals(user.publicKey(), null)).includes("254712000001"));
});

test("initiated is never shown as paid", async () => {
  const w = await create();
  wait(60_000);
  const l = await look(w.id);
  assert.equal(l.status, "Initiated");
  assert.equal(l.payout.status, "none");
});

test("database refuses Completed without both legs", async () => {
  const w = await create();
  await assert.rejects((await db()).query("UPDATE withdrawals SET status='Completed' WHERE id=$1", [w.id]), /completed_needs_both/);
  await assert.rejects((await db()).query("UPDATE withdrawals SET payout_status='queued' WHERE id=$1", [w.id]), /payout_needs_chain/);
});

test("idempotency: same key returns the same withdrawal, changed body is refused", async () => {
  const q = await createQuote(user.publicKey(), "10");
  const k = key();
  const body = { quoteId: q.id, phone: "0712000001" };
  const rs = await Promise.all([1, 2, 3].map(() => createWithdrawal(user.publicKey(), body, k)));
  assert.equal(new Set(rs.map((r) => r.id)).size, 1);
  assert.equal(await count("withdrawals"), 1);
  await rejects(createWithdrawal(user.publicKey(), { ...body, phone: "0712000002" }, k), "key_reused");
  await rejects(createWithdrawal(user.publicKey(), body, key()), "quote_used");
  await rejects(createWithdrawal(user.publicKey(), body, null), "no_key");
});

test("quotes: expiry, ownership, limits, rate outage", async () => {
  const q = await createQuote(user.publicKey(), "10");
  await rejects(createWithdrawal(stranger.publicKey(), { quoteId: q.id, phone: "0712000001" }, key()), "no_quote");
  wait(5 * 60_000 + 1);
  await rejects(createWithdrawal(user.publicKey(), { quoteId: q.id, phone: "0712000001" }, key()), "quote_expired");
  await rejects(createQuote(user.publicKey(), "5000"), "too_large");
  await rejects(createQuote(user.publicKey(), "1e3"), "bad_amount");
  const rate = deps.rate;
  deps.rate = async () => Promise.reject(new Error("down"));
  await rejects(createQuote(user.publicKey(), "10"), "no_rate");
  deps.rate = rate;
});

test("phones", async () => {
  for (const p of ["", "12345", "0812345678", "+255712000001", "07120000011", "abc"]) {
    const q = await createQuote(user.publicKey(), "10");
    await rejects(createWithdrawal(user.publicKey(), { quoteId: q.id, phone: p }, key()), "bad_phone");
  }
  for (const p of ["0712 000 001", "+254 712000001", "254712000001", "712000001"]) {
    const w = await create(p);
    assert.equal(w.phoneFull, "0712000001");
    await cancelWithdrawal(user.publicKey(), w.id);
  }
});

test("insufficient balance is refused; abandoned requests make room", async () => {
  usdc = "5.0000000";
  await rejects(create(), "insufficient");
  usdc = "100.0000000";
  const first = await create();
  wait(10);
  await create();
  await create();
  const fourth = await create(); // abandoned requests never block a new one
  assert.equal(fourth.status, "Initiated");
  assert.equal((await look(first.id)).status, "Cancelled");
  assert.equal(await count("withdrawals", "status='Initiated'"), 3);
});

test("altered, unsigned and wrong-network transactions are rejected", async () => {
  const w = await create();
  const other = new TransactionBuilder(new Account(user.publicKey(), "100"), { fee: "100", networkPassphrase: PASSPHRASE, memo: Memo.text(w.reference) })
    .addOperation(Operation.payment({ destination: treasury.publicKey(), asset: new Asset(USDC_CODE, USDC_ISSUER), amount: "1" })).setTimeout(60).build();
  other.sign(user);
  await rejects(submitWithdrawal(user.publicKey(), w.id, other.toXDR()), "altered");
  await rejects(submitWithdrawal(user.publicKey(), w.id, w.toSign!.xdr), "unsigned");
  await rejects(submitWithdrawal(user.publicKey(), w.id, "nonsense"), "bad_xdr");
  assert.equal((await look(w.id)).status, "Initiated");
});

test("other people cannot see or act on a withdrawal", async () => {
  const w = await create();
  await rejects(getWithdrawal(stranger.publicKey(), w.id), "not_found");
  await rejects(cancelWithdrawal(stranger.publicKey(), w.id), "not_found");
  assert.deepEqual(await listWithdrawals(stranger.publicKey(), null), []);
});

test("submit timeout but the payment landed", async () => {
  mode = "timeout-landed";
  const w = await create();
  const p = await pay(w);
  assert.equal(p.onchain.status, "verified");
  assert.equal(await count("deposits"), 1);
});

test("submit timeout and lost: stays Pending, is resent, then expires only after the ledger passes the deadline", async () => {
  mode = "timeout-lost";
  const w = await create();
  const p = await pay(w);
  assert.equal(p.status, "Pending");
  const before = submitted;
  await look(w.id);
  assert.ok(submitted > before);
  mode = "down";
  wait(11 * 60_000);
  assert.equal((await look(w.id)).status, "Pending");
  mode = "timeout-lost";
  const e = await look(w.id);
  assert.equal(e.status, "Expired");
  assert.equal(e.whereIsUsdc, "Still in your wallet");
});

test("double submit pays once", async () => {
  const w = await create();
  const x = sign(w.toSign!.xdr);
  await Promise.all([submitWithdrawal(user.publicKey(), w.id, x), submitWithdrawal(user.publicKey(), w.id, x)]);
  assert.equal(await count("deposits"), 1);
  assert.equal(submitted, 1);
});

test("bad sequence goes back to Initiated and can be rebuilt", async () => {
  mode = "bad_seq";
  const w = await create();
  const p = await pay(w);
  assert.equal(p.status, "Initiated");
  assert.match(p.error!, /Sign again/);
  mode = "ok";
  wait(1000);
  const r = await rebuildWithdrawal(user.publicKey(), w.id);
  assert.equal((await pay(r)).onchain.status, "verified");
});

test("failed on Stellar: Failed, hash kept, plain reason, no payout, no refund", async () => {
  mode = "fail";
  const w = await create();
  const p = await pay(w);
  assert.equal(p.status, "Failed");
  assert.equal(p.onchain.status, "failed");
  assert.ok(p.onchain.hash);
  assert.match(p.error!, /not have enough USDC/);
  assert.equal(p.payout.status, "none");
  assert.equal(await count("refunds"), 0);
});

test("cancel only before sending; a payment after cancelling is returned", async () => {
  const w = await create();
  const signed = sign(w.toSign!.xdr);
  await cancelWithdrawal(user.publicKey(), w.id);
  await rejects(submitWithdrawal(user.publicKey(), w.id, signed), "closed");
  landXdr(signed);
  await sweep();
  const l = await look(w.id);
  assert.equal(l.status, "Cancelled");
  assert.equal(l.payout.status, "none");
  assert.equal(await count("refunds", "status='confirmed'"), 1);
  const w2 = await create();
  await pay(w2);
  await rejects(cancelWithdrawal(user.publicKey(), w2.id), "too_late");
});

test("tab closed: the sweep finds a payment by its reference", async () => {
  const w = await create();
  landXdr(sign(w.toSign!.xdr));
  await sweep();
  assert.equal((await look(w.id)).onchain.status, "verified");
});

test("sweeping and ingesting again changes nothing", async () => {
  const w = await create();
  const p = await pay(w);
  await sweep();
  await sweep();
  assert.equal(await ingest(p.onchain.hash!), "seen");
  assert.equal(await count("deposits"), 1);
  assert.equal(await count("sim_payouts"), 1);
});

test("a second payment with the same reference is returned, never counted", async () => {
  const w = await create();
  await pay(w);
  land(fakeHash(), w.reference, [token()]);
  await sweep();
  assert.equal(await count("deposits", "disposition='duplicate'"), 1);
  assert.equal(await count("refunds", "status='confirmed'"), 1);
  wait(6000);
  assert.equal((await look(w.id)).status, "Completed");
  assert.equal(await count("sim_payouts"), 1);
});

for (const [name, ops, opts] of [
  ["wrong amount", [token("payment", { amount: "9.0000000" })], {}],
  ["overpayment", [token("payment", { amount: "11.0000000" })], {}],
  ["someone else paying", [token("payment", { from: stranger.publicKey() })], { source: stranger.publicKey() }],
] as any[])
  test(`${name}: not applied, returned, request stays open`, async () => {
    const w = await create();
    land(fakeHash(), w.reference, ops, opts);
    await sweep();
    const l = await look(w.id);
    assert.equal(l.status, "Initiated");
    assert.equal(l.onchain.status, "none");
    assert.equal(await count("refunds", "status='confirmed'"), 1);
    assert.equal((await pay(w)).onchain.status, "verified");
  });

test("dust with someone's reference cannot harm them and is not returned", async () => {
  const w = await create();
  land(fakeHash(), w.reference, [token("payment", { from: stranger.publicKey(), amount: "0.0000001" })], { source: stranger.publicKey() });
  await sweep();
  assert.equal(await count("refunds"), 0);
  assert.equal((await pay(w)).onchain.status, "verified");
});

test("fake USDC, wrong memo type, no memo and self-payment do nothing", async () => {
  const w = await create();
  land(fakeHash(), w.reference, [token("payment", { asset_issuer: stranger.publicKey() })]);
  land(fakeHash(), w.reference, [token()], { memoType: "hash" });
  land(fakeHash(), null, [token()]);
  land(fakeHash(), w.reference, [token("payment", { from: treasury.publicKey() })]);
  await sweep();
  assert.equal((await look(w.id)).onchain.status, "none");
  assert.equal(await count("deposits", "disposition='unmatched'"), 2);
});

test("lower-case reference, split operations, path payment and contract transfer are recognised", async () => {
  const variants: any[] = [
    [(r: string) => r.toLowerCase(), [token()]],
    [(r: string) => r, [token("payment", { amount: "4.0000000" }), token("payment", { amount: "6.0000000" })]],
    [(r: string) => r, [token("path_payment_strict_receive", { source_asset_type: "native", source_amount: "16" })]],
    [(r: string) => r, [op({ type: "invoke_host_function", asset_balance_changes: [{ type: "transfer", asset_type: "credit_alphanum4", asset_code: USDC_CODE, asset_issuer: USDC_ISSUER, from: user.publicKey(), to: treasury.publicKey(), amount: "10.0000000" }], to: treasury.publicKey() })]],
  ];
  for (const [m, ops] of variants) {
    const w = await create();
    land(fakeHash(), m(w.reference), ops);
    await sweep();
    assert.equal((await look(w.id)).onchain.status, "verified");
  }
});

test("fee-bumped transaction counts once under both hashes", async () => {
  const w = await create();
  const inner = fakeHash(), outer = fakeHash();
  const extra = { inner_transaction: { hash: inner }, fee_bump_transaction: { hash: outer } };
  land(outer, w.reference, [token()], { extra });
  txs.set(inner, txs.get(outer)!);
  await ingest(inner);
  await ingest(outer);
  assert.equal(await count("deposits"), 1);
});

test("paid in time but seen after expiry still counts; paid late is returned", async () => {
  const w = await create();
  const t0 = now;
  wait(11 * 60_000);
  assert.equal((await look(w.id)).status, "Expired");
  land(fakeHash(), w.reference, [token()], { at: t0 + 60_000 });
  await sweep();
  assert.equal((await look(w.id)).onchain.status, "verified");

  const l = await create();
  wait(11 * 60_000);
  await look(l.id);
  land(fakeHash(), l.reference, [token()]);
  await sweep();
  assert.equal((await look(l.id)).status, "Expired");
  assert.equal(await count("deposits", "disposition='late'"), 1);
  assert.equal(await count("refunds", "status='confirmed'"), 1);
});

test("testnet reset: a cursor from the future is dropped", async () => {
  const w = await create();
  await (await db()).query("INSERT INTO kv (key,value) VALUES ('treasury_cursor', $1)", [String(99_999_999n << 32n)]);
  landXdr(sign(w.toSign!.xdr));
  await sweep();
  assert.equal((await look(w.id)).onchain.status, "verified");
});

for (const [phone, status, payout] of [["0712000010", "Failed", "failed"], ["0712000011", "Failed", "failed"], ["0712000012", "Failed", "failed"], ["0712000013", "Cancelled", "cancelled"], ["0712000022", "Expired", "expired"]] as const)
  test(`payout ${payout} (${phone}): USDC returned after the hold`, async () => {
    const w = await run(phone);
    assert.equal(w.status, status);
    assert.equal(w.payout.status, payout);
    assert.equal(w.refund.status, "pending");
    wait(9000);
    const r = await look(w.id);
    assert.equal(r.status, status);
    assert.equal(r.refund.status, "confirmed");
    assert.ok(r.refund.hash);
    assert.equal(r.whereIsUsdc, "Back in your wallet");
    await sweep();
    assert.equal(await count("refunds"), 1);
  });

test("slow payout waits", async () => {
  const w = await run("0712000021", 30_000);
  assert.equal(w.status, "Processing");
  wait(31_000);
  assert.equal((await look(w.id)).status, "Completed");
});

test("payout that never answers goes to review and is not refunded", async () => {
  const w = await run("0712000020", 11 * 60_000);
  assert.equal(w.status, "Processing");
  assert.equal(w.payout.status, "review");
  assert.equal(w.refund.status, "none");
  assert.equal(await count("refunds"), 0);
});

test("duplicate and out-of-order callbacks", async () => {
  const a = await run("0712000030", 7000);
  assert.equal(a.status, "Completed");
  assert.equal(await count("withdrawal_events", `message='Success reported' AND withdrawal_id='${a.id}'`), 1);
  const b = await run("0712000031", 7000);
  assert.equal(b.status, "Completed");
  assert.equal(b.review, null);
});

test("forged callback is refused and logged", async () => {
  const w = await run("0712000032", 3000);
  assert.equal(w.status, "Processing");
  assert.equal(await count("provider_events", "accepted=false AND reason='unknown token'"), 1);
  wait(5000);
  assert.equal((await look(w.id)).status, "Completed");
});

test("wrong reported amount goes to review, not Completed", async () => {
  const w = await run("0712000033");
  assert.equal(w.status, "Processing");
  assert.match(w.review!, /Reported 1289 KES, expected 1288/);
});

const raw = async (id: string) => (await (await db()).query("SELECT * FROM withdrawals WHERE id=$1", [id]))[0]!;
const ok = (w: any, extra: any = {}) => JSON.stringify({ Result: { ResultCode: 0, OriginatorConversationID: w.reference, ConversationID: w.provider_ref ?? "X", ResultParameters: { ResultParameter: [{ Key: "TransactionAmount", Value: 1288 }] }, ...extra } });

test("success reported before the Stellar payment is verified cannot complete", async () => {
  const w = await raw((await create()).id);
  const r = await handleCallback("simulator", w.payout_token, "result", ok(w));
  assert.equal(r.result, "ignored: not verified");
  assert.equal((await look(w.id)).status, "Initiated");
});

test("callback checks: identifiers, replay, unreadable, wrong provider", async () => {
  const c = await create("0712000020");
  await pay(c);
  await look(c.id);
  const w = await raw(c.id);
  assert.equal((await handleCallback("simulator", w.payout_token, "result", ok(w, { OriginatorConversationID: "PB-OTHER" }))).status, 401);
  assert.equal((await handleCallback("simulator", w.payout_token, "result", ok(w, { ConversationID: "other" }))).status, 401);
  assert.equal((await handleCallback("simulator", w.payout_token, "result", "{not json")).status, 400);
  assert.equal((await handleCallback("daraja", w.payout_token, "result", ok(w))).status, 401);
  assert.equal((await handleCallback("simulator", w.payout_token, "result", ok(w))).result, "succeeded");
  assert.equal((await handleCallback("simulator", w.payout_token, "result", ok(w))).result, "duplicate");
  assert.equal((await look(w.id)).status, "Completed");
});

test("a conflicting later report is flagged, not applied", async () => {
  const c = await run("0712000010");
  const w = await raw(c.id);
  assert.equal((await handleCallback("simulator", w.payout_token, "result", ok(w))).result, "conflict");
  wait(60_000);
  const l = await look(c.id);
  assert.equal(l.status, "Failed");
  assert.match(l.review!, /Conflicting/);
  assert.equal(l.refund.status, "failed"); // stopped, so it cannot be paid twice
  assert.equal(await count("refunds", "status='held'"), 1);
  await sweep();
  assert.equal([...txs.values()].filter((t) => t.ops[0]?.from === treasury.publicKey()).length, 0);
});

test("payout request that cannot be confirmed is retried with the same reference, once", async () => {
  const { simulator } = await import("./providers/simulator.ts");
  const real = simulator.create;
  let calls = 0;
  simulator.create = async (r) => (calls++ === 0 ? (await real(r), { kind: "unknown" }) : real(r));
  const w = await create();
  await pay(w);
  await look(w.id);
  simulator.create = real;
  assert.equal(await count("sim_payouts"), 1);
  wait(6000);
  assert.equal((await look(w.id)).status, "Completed");
});

test("refund: crash after signing resends the same transaction; impossible refunds go to review", async () => {
  refundMode = "lost";
  const w = await run("0712000010");
  wait(9000);
  assert.equal((await look(w.id)).refund.status, "submitted");
  const [r1] = await (await db()).query("SELECT hash FROM refunds");
  refundMode = "ok";
  assert.equal((await look(w.id)).refund.status, "confirmed");
  const [r2] = await (await db()).query("SELECT hash FROM refunds");
  assert.equal(r1!.hash, r2!.hash);

  refundMode = "no_trust";
  const f = await run("0712000010");
  wait(9000);
  const l = await look(f.id);
  assert.equal(l.refund.status, "failed");
  assert.match(l.review!, /Return failed/);
});

test("refund rebuilt only after its window has passed on the ledger", async () => {
  refundMode = "lost";
  const w = await run("0712000010");
  wait(9000);
  await look(w.id);
  const [a] = await (await db()).query("SELECT hash FROM refunds");
  wait(30_000);
  await look(w.id);
  const [b] = await (await db()).query("SELECT hash FROM refunds");
  assert.equal(a!.hash, b!.hash);
  wait(40_000);
  refundMode = "ok";
  await look(w.id);
  assert.equal((await look(w.id)).refund.status, "confirmed");
  assert.equal([...txs.values()].filter((t) => t.ops[0]?.from === treasury.publicKey()).length, 1);
});

test("too many payments still in flight are refused", async () => {
  mode = "timeout-lost";
  for (let i = 0; i < 3; i++) await pay(await create());
  await rejects(create(), "too_many");
});

test("one unreadable payment does not block the rest", async () => {
  const w = await create();
  const bad = land(fakeHash(), w.reference, [token("payment", { amount: "not-a-number" })]);
  assert.ok(bad);
  landXdr(sign(w.toSign!.xdr));
  await sweep();
  assert.equal((await look(w.id)).onchain.status, "verified");
});

test("a saved position older than Horizon's history moves on", async () => {
  const w = await create();
  const real = deps.horizon.payments;
  let asked: string[] = [];
  deps.horizon.payments = (async (a: string, c: string) => (asked.push(c), c === "5" ? "gone" : real(a, c))) as any;
  await (await db()).query("INSERT INTO kv (key,value) VALUES ('treasury_cursor','5')");
  landXdr(sign(w.toSign!.xdr));
  await sweep();
  deps.horizon.payments = real;
  assert.equal((await look(w.id)).onchain.status, "verified");
  assert.notEqual((await (await db()).query("SELECT value FROM kv WHERE key='treasury_cursor'"))[0]!.value, "5");
});

test("a payout request that is never confirmed is flagged, and keeps trying", async () => {
  const { simulator } = await import("./providers/simulator.ts");
  const real = simulator.create;
  simulator.create = async () => ({ kind: "unknown" });
  const w = await create();
  await pay(w);
  wait(11 * 60_000);
  const l = await look(w.id);
  assert.equal(l.status, "Processing");
  assert.match(l.review!, /not confirmed/);
  assert.equal(l.refund.status, "none");
  simulator.create = real;
  await look(w.id);
  wait(6000);
  const c = await look(w.id);
  assert.equal(c.status, "Completed");
  assert.equal(c.review, null);
});

test("a lock left by a crashed process is taken over within 30 seconds", async () => {
  const w = await create();
  landXdr(sign(w.toSign!.xdr));
  await (await db()).query("INSERT INTO leases (key, until) VALUES ('sweep', $1)", [new Date(now + 30_000)]);
  assert.equal((await sweep()).ran, false);
  wait(30_001);
  assert.equal((await sweep()).ran, true);
  assert.equal((await look(w.id)).onchain.status, "verified");
});

test("two requests advancing together request one payout", async () => {
  const w = await create();
  landXdr(sign(w.toSign!.xdr));
  await ingest(hex((TransactionBuilder.fromXDR(w.toSign!.xdr, PASSPHRASE) as any).hash()));
  await Promise.all([advance(w.id), advance(w.id), advance(w.id)]);
  assert.equal(await count("withdrawal_events", "message='Request accepted'"), 1);
});

test("sign-in: works once, rejects replays, wrong signer and contract wallets", async () => {
  const c = await createChallenge(user.publicKey());
  await rejects(verifyChallenge(sign(c.xdr, stranger)), "sign_in_failed");
  const c2 = await createChallenge(user.publicKey());
  const signed = sign(c2.xdr);
  const s = await verifyChallenge(signed);
  assert.equal(s.wallet, user.publicKey());
  await rejects(verifyChallenge(signed), "sign_in_failed");
  assert.equal(await requireWallet(new Request("http://x", { headers: { authorization: `Bearer ${s.token}` } })), user.publicKey());
  await rejects(requireWallet(new Request("http://x", { headers: { authorization: "Bearer nope" } })), "signed_out");
  await rejects(createChallenge("CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"), "contract_wallet");
  await rejects(createChallenge("hello"), "bad_address");
});

test("Daraja result parsing", async () => {
  const { parseDaraja } = await import("./providers/daraja.ts");
  const good = parseDaraja({ Result: { ResultCode: 0, ConversationID: "AG", OriginatorConversationID: "PB-X", ResultParameters: { ResultParameter: [{ Key: "TransactionAmount", Value: 10 }, { Key: "TransactionReceipt", Value: "SG1" }] } } });
  assert.deepEqual([good!.status, good!.amount, good!.receipt], ["succeeded", "10", "SG1"]);
  assert.equal(parseDaraja({ Result: { ResultCode: 2001, ResultDesc: "x" } })!.status, "failed");
  assert.equal(parseDaraja({ Result: { ResultCode: 0, ResultParameters: { ResultParameter: { Key: "TransactionStatus", Value: "Completed" } } } })!.viaStatusQuery, true);
  for (const b of [null, {}, { Result: null }, { Result: {} }, "x", 1]) assert.equal(parseDaraja(b), null);
});
