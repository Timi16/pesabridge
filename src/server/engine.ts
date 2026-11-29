import { StrKey } from "@stellar/stellar-sdk";
import { trimUsdc } from "../lib/money.ts";
import { db, type Query, type Row } from "./db.ts";
import { deps } from "./deps.ts";
import { USDC_CODE, USDC_ISSUER, env } from "./env.ts";
import { HorizonDown, explain, type HOp, type HTx } from "./horizon.ts";
import { deliverDue } from "./providers/simulator.ts";
import { provider } from "./providers/index.ts";
import type { ProviderUpdate } from "./providers/types.ts";
import { REFERENCE, normaliseMemo, sha256 } from "./refs.ts";
import { buildRefund } from "./stellar.ts";
import { netCredit, verify } from "./verify.ts";

const LEASE_MS = 45_000;
/** Dust below this is recorded but not sent back. */
const MIN_REFUND = 100_000n;
const MAX_REFUND_ATTEMPTS = 5;
const CHASE_EVERY_MS = 60_000;
const SWEEP_LEASE_MS = 30_000;

export type Source = "user" | "stellar" | "provider" | "simulator" | "system";

export async function event(q: Query, withdrawalId: string, source: Source, message: string, data?: unknown) {
  await q("INSERT INTO withdrawal_events (withdrawal_id, source, message, data, created_at) VALUES ($1,$2,$3,$4,$5)", [
    withdrawalId, source, message, data === undefined ? null : JSON.stringify(data), new Date(deps.now()),
  ]);
}

const at = (ms: number) => new Date(ms);
const ms = (d: string | Date) => new Date(d).getTime();
const callbackBase = (w: Row) => `${env().callbackUrl}/api/webhooks/payout/${w.provider}/${w.payout_token}`;

async function takeLease(key: string, forMs: number): Promise<boolean> {
  const d = await db();
  const r = await d.query(
    "INSERT INTO leases (key, until) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET until=$2 WHERE leases.until < $3 RETURNING key",
    [key, at(deps.now() + forMs), at(deps.now())],
  );
  return r.length > 0;
}
/** Keeps a lease alive while work is under way. Short leases mean a crashed process blocks others only briefly. */
const renewLease = async (key: string, forMs: number) => (await db()).query("UPDATE leases SET until=$2 WHERE key=$1", [key, at(deps.now() + forMs)]);
const dropLease = async (key: string) => (await db()).query("DELETE FROM leases WHERE key=$1", [key]);

const canonical = (tx: HTx) => tx.fee_bump_transaction?.hash ?? tx.hash;

/* ---------- Stellar leg ---------- */

export type Ingested = "missing" | "irrelevant" | "seen" | "settled" | "rejected" | "unmatched" | "failed";

/** Re-reads a transaction from Stellar and applies whatever it proves. Safe to call any number of times. */
export async function ingest(hash: string): Promise<Ingested> {
  const tx = await deps.horizon.tx(hash);
  if (!tx) return "missing";
  const ops: HOp[] = await deps.horizon.ops(hash);
  const txHash = canonical(tx);
  const treasury = env().treasury.publicKey();
  const memo = tx.memo_type === "text" ? normaliseMemo(tx.memo ?? "") : "";
  const d = await db();

  return d.tx(async (q) => {
    const [w] = REFERENCE.test(memo) ? await q("SELECT * FROM withdrawals WHERE reference=$1 FOR UPDATE", [memo]) : [];

    if (!tx.successful) {
      const ours = w && [tx.hash, tx.inner_transaction?.hash].includes(w.expected_hash) && ["Initiated", "Pending"].includes(w.status);
      if (!ours) return "irrelevant";
      await q("UPDATE withdrawals SET status='Failed', onchain_status='failed', tx_hash=$2, ledger=$3, closed_at=$4, error=COALESCE(error,$5), updated_at=$6 WHERE id=$1", [
        w.id, txHash, tx.ledger, at(ms(tx.created_at)), "The payment reached Stellar but failed there. Your USDC did not move.", at(deps.now()),
      ]);
      await event(q, w.id, "stellar", "Payment failed on Stellar Testnet", { hash: txHash, ledger: tx.ledger });
      return "failed";
    }

    const credit = netCredit(ops, treasury, USDC_CODE, USDC_ISSUER);
    if (credit <= 0n) return "irrelevant";

    const v = w
      ? verify(
          { destination: treasury, assetCode: USDC_CODE, assetIssuer: USDC_ISSUER, stroops: BigInt(w.amount), memo: w.reference, payer: w.wallet, notAfter: ms(w.expires_at) },
          tx, ops,
        )
      : null;
    const settles = !!v?.ok && w!.onchain_status !== "verified" && !w!.tx_hash && (["Initiated", "Pending"].includes(w!.status) || (w!.status === "Expired" && w!.payout_status === "none"));
    const from = v?.from ?? ops.find((o) => o.to === treasury)?.from ?? tx.source_account;
    const disposition = !w ? "unmatched" : settles ? "settled" : w.tx_hash ? "duplicate" : v!.ok || v!.failed === "Inside the signing window" ? "late" : "mismatch";

    const fresh = await q("INSERT INTO deposits (tx_hash, withdrawal_id, from_addr, amount, disposition, reason, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING tx_hash", [
      txHash, w?.id ?? null, from, credit.toString(), disposition, v?.failed ?? null, at(deps.now()),
    ]);
    if (!fresh.length) return "seen";
    if (!w || !v) return "unmatched";

    if (settles) {
      await q(
        `UPDATE withdrawals SET status='Processing', onchain_status='verified', payout_status='queued', tx_hash=$2, ledger=$3, closed_at=$4, checks=$5, error=NULL, updated_at=$6 WHERE id=$1`,
        [w.id, txHash, tx.ledger, at(ms(tx.created_at)), JSON.stringify(v.checks), at(deps.now())],
      );
      await event(q, w.id, "stellar", `Included in ledger ${tx.ledger}`, { hash: txHash, ledger: tx.ledger, closedAt: tx.created_at });
      await event(q, w.id, "stellar", "All eight checks passed", v.checks);
      return "settled";
    }

    await event(q, w.id, "stellar", `A payment was not applied: ${disposition}${v.failed ? ` (${v.failed.toLowerCase()})` : ""}`, { hash: txHash, checks: v.checks });
    if (credit >= MIN_REFUND && StrKey.isValidEd25519PublicKey(from) && from !== treasury) {
      await q("INSERT INTO refunds (deposit_hash, withdrawal_id, to_addr, amount, memo, not_before, created_at) VALUES ($1,$2,$3,$4,$5,$6,$6) ON CONFLICT DO NOTHING", [
        txHash, w.id, from, credit.toString(), "RF" + w.reference.slice(2), at(deps.now()),
      ]);
    }
    return "rejected";
  });
}

/** After submitting, or while waiting: find out what Stellar did with our transaction. */
async function settleOnchain(w: Row): Promise<void> {
  const seen = w.expected_hash ? await ingest(w.expected_hash) : "missing";
  if (seen !== "missing") return;
  const closed = await deps.horizon.latestClose();
  const d = await db();
  if (closed > ms(w.expires_at)) {
    // The time bound has passed on the ledger, so this transaction can never land.
    await d.tx(async (q) => {
      const r = await q("UPDATE withdrawals SET status='Expired', error=$2, updated_at=$3 WHERE id=$1 AND status IN ('Initiated','Pending') RETURNING id", [
        w.id, "The payment was not made in time. Your USDC did not leave your wallet.", at(deps.now()),
      ]);
      if (r.length) await event(q, w.id, "system", "Expired before any payment reached Stellar");
    });
    return;
  }
  if (w.status === "Pending" && w.signed_xdr) {
    const r = await deps.horizon.submit(w.signed_xdr); // the same transaction; resending cannot pay twice
    if (r.kind === "ok") await ingest(r.hash);
    else if (r.kind === "rejected") await applyRejection(w.id, w.expected_hash, r.codes);
  }
}

export async function applyRejection(id: string, expectedHash: string, codes: string[]): Promise<void> {
  // A rejection can mean "already applied" or "in a ledger but failed". The ledger decides.
  const d = await db();
  const inLedger = codes.some((c) => c === "tx_failed" || c === "tx_fee_bump_inner_failed");
  if (inLedger) await d.query("UPDATE withdrawals SET error=$2 WHERE id=$1 AND status='Pending'", [id, explain(codes)]);
  if ((await ingest(expectedHash)) !== "missing") return;
  await d.tx(async (q) => {
    const late = codes.includes("tx_too_late");
    const r = await q(
      "UPDATE withdrawals SET status=$2, onchain_status='rejected', error=$3, updated_at=$4 WHERE id=$1 AND status='Pending' AND expected_hash=$5 RETURNING id",
      [id, late ? "Expired" : "Initiated", explain(codes), at(deps.now()), expectedHash],
    );
    if (r.length) await event(q, id, "stellar", `Not accepted: ${explain(codes)}`, { codes });
  });
}

/* ---------- Payout leg ---------- */

async function requestPayout(w: Row): Promise<void> {
  const p = provider(w.provider);
  const r = await p.create({ reference: w.reference, payoutKes: w.payout_kes, phone: w.phone, callbackBase: callbackBase(w) });
  const d = await db();
  if (r.kind === "unknown") {
    await d.query("UPDATE withdrawals SET payout_checked_at=$2 WHERE id=$1", [w.id, at(deps.now())]);
    if (deps.now() - ms(w.closed_at) > env().stuckAfterMs && !w.review)
      await d.tx(async (q) => {
        await q("UPDATE withdrawals SET review=$2, updated_at=$3 WHERE id=$1 AND payout_status='queued'", [w.id, "The payout service has not confirmed the request", at(deps.now())]);
        await event(q, w.id, "system", "The payout service has not confirmed the request. Still trying with the same reference");
      });
    return; // still queued; retried with the same reference
  }
  if (r.kind === "refused") {
    await d.tx(async (q) => {
      const [cur] = await q("SELECT * FROM withdrawals WHERE id=$1 FOR UPDATE", [w.id]);
      if (cur?.payout_status === "queued") await finishPayout(q, cur, { status: "failed", reason: r.reason }, p.source);
    });
    return;
  }
  await d.tx(async (q) => {
    const u = await q(
      "UPDATE withdrawals SET payout_status='requested', review=NULL, provider_ref=COALESCE($2, provider_ref), payout_requested_at=COALESCE(payout_requested_at,$3), payout_checked_at=$3, updated_at=$3 WHERE id=$1 AND payout_status='queued' RETURNING id",
      [w.id, r.kind === "accepted" ? r.providerRef : null, at(deps.now())],
    );
    if (u.length) await event(q, w.id, p.source, r.kind === "duplicate" ? "Request already accepted earlier" : "Request accepted");
  });
}

const FINAL = ["succeeded", "failed", "expired", "cancelled"];

/** Applies a provider report. The row must be locked by the caller. */
async function finishPayout(q: Query, w: Row, u: ProviderUpdate, source: Source): Promise<string> {
  if (w.onchain_status !== "verified" || w.payout_status === "none") {
    await event(q, w.id, source, "Report ignored: the Stellar payment is not verified", { reported: u.status });
    return "ignored: not verified";
  }
  if (FINAL.includes(w.payout_status)) {
    if (u.status === w.payout_status || u.status === "processing") return "ignored: already final";
    await q("UPDATE withdrawals SET review=$2, updated_at=$3 WHERE id=$1", [w.id, `Conflicting report: ${u.status} after ${w.payout_status}`, at(deps.now())]);
    await event(q, w.id, source, `Conflicting report: ${u.status} after ${w.payout_status}. Sent to review`);
    if (u.status === "succeeded") {
      // It may have paid after all. If the USDC has not gone back yet, stop it: returning it too would pay twice.
      const held = await q("UPDATE refunds SET status='held' WHERE deposit_hash=$1 AND status='pending' RETURNING deposit_hash", [w.tx_hash]);
      if (held.length) {
        await q("UPDATE withdrawals SET refund_status='failed' WHERE id=$1", [w.id]);
        await event(q, w.id, "system", "The return was stopped until someone reviews it");
      }
    }
    return "conflict";
  }
  if (u.status === "processing") {
    await q("UPDATE withdrawals SET payout_status = CASE WHEN payout_status='review' THEN 'review' ELSE 'processing' END, updated_at=$2 WHERE id=$1", [w.id, at(deps.now())]);
    await event(q, w.id, source, "Reported as in progress");
    return "processing";
  }
  if (u.status === "succeeded") {
    if (u.amount === undefined || Number(u.amount) !== Number(w.payout_kes)) {
      const why = u.amount === undefined ? "Success was reported without an amount" : `Reported ${u.amount} KES, expected ${w.payout_kes} KES`;
      await q("UPDATE withdrawals SET payout_status='review', review=$2, updated_at=$3 WHERE id=$1", [w.id, why, at(deps.now())]);
      await event(q, w.id, source, `${why}. Sent to review`);
      return "review";
    }
    await q(
      "UPDATE withdrawals SET status='Completed', payout_status='succeeded', payout_final_at=$2, provider_receipt=$3, provider_ref=COALESCE(provider_ref,$4), review=NULL, error=NULL, updated_at=$2 WHERE id=$1",
      [w.id, at(deps.now()), u.receipt ?? null, u.providerRef ?? null],
    );
    await event(q, w.id, source, "Success reported", { receipt: u.receipt });
    return "succeeded";
  }
  const status = u.status === "failed" ? "Failed" : u.status === "expired" ? "Expired" : "Cancelled";
  await q(
    "UPDATE withdrawals SET status=$2, payout_status=$3, payout_final_at=$4, error=$5, refund_status='pending', review=NULL, updated_at=$4 WHERE id=$1",
    [w.id, status, u.status, at(deps.now()), `The payout was reported ${u.status}: ${u.reason}.`],
  );
  await q("INSERT INTO refunds (deposit_hash, withdrawal_id, to_addr, amount, memo, not_before, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING", [
    w.tx_hash, w.id, w.wallet, w.amount, "RF" + w.reference.slice(2), at(deps.now() + env().refundHoldMs), at(deps.now()),
  ]);
  await event(q, w.id, source, `${u.status === "failed" ? "Failure" : status} reported: ${u.reason}`);
  return u.status;
}

export async function handleCallback(providerId: string, token: string, kind: string, raw: string): Promise<{ status: number; result: string }> {
  const d = await db();
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    /* rejected below */
  }
  const [w] = await d.query("SELECT id, reference FROM withdrawals WHERE payout_token=$1 AND provider=$2", [token, providerId]);
  const key = sha256(`${providerId}|${w ? token : "unknown"}|${kind}|${raw}`);
  const log = (q: Query, accepted: boolean, reason: string) =>
    q("INSERT INTO provider_events (dedupe_key, provider, reference, accepted, reason, body, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id", [
      key, providerId, w?.reference ?? null, accepted, reason, body === null ? null : JSON.stringify(body), at(deps.now()),
    ]);

  if (!w) {
    await log(d.query, false, "unknown token");
    return { status: 401, result: "unknown token" };
  }
  return d.tx(async (q) => {
    const [row] = await q("SELECT * FROM withdrawals WHERE id=$1 FOR UPDATE", [w.id]);
    const p = provider(providerId);
    if (kind === "timeout") {
      if ((await log(q, true, "queue timeout")).length) await event(q, w.id, p.source, "The request timed out in the provider's queue. Waiting for a status");
      return { status: 200, result: "timeout noted" };
    }
    const u = p.parse(body);
    if (!u) {
      await log(q, false, "unreadable");
      return { status: 400, result: "unreadable" };
    }
    const direct = !u.viaStatusQuery;
    if (direct && (u.reference !== row!.reference || (row!.provider_ref && u.providerRef !== row!.provider_ref))) {
      await log(q, false, "identifiers do not match");
      await event(q, w.id, "system", "A callback was rejected: its identifiers do not match");
      return { status: 401, result: "identifiers do not match" };
    }
    if (!(await log(q, true, "received")).length) return { status: 200, result: "duplicate" };
    return { status: 200, result: await finishPayout(q, row!, u, p.source) };
  });
}

async function followPayout(w: Row): Promise<void> {
  if (w.provider === "simulator") await deliverDue(w.reference);
  const d = await db();
  const [cur] = await d.query("SELECT * FROM withdrawals WHERE id=$1", [w.id]);
  if (!cur || !["requested", "processing", "review"].includes(cur.payout_status)) return;
  const since = deps.now() - ms(cur.payout_requested_at);
  if (deps.now() - ms(cur.payout_checked_at ?? cur.payout_requested_at) > CHASE_EVERY_MS) {
    await d.query("UPDATE withdrawals SET payout_checked_at=$2 WHERE id=$1", [w.id, at(deps.now())]);
    const p = provider(cur.provider);
    const u = await p.chase({ reference: cur.reference, payoutKes: cur.payout_kes, phone: cur.phone, callbackBase: callbackBase(cur), providerRef: cur.provider_ref });
    if (u)
      await d.tx(async (q) => {
        const [row] = await q("SELECT * FROM withdrawals WHERE id=$1 FOR UPDATE", [w.id]);
        if (row) await finishPayout(q, row, u, p.source);
      });
  }
  if (since > env().stuckAfterMs) {
    await d.tx(async (q) => {
      const r = await q("UPDATE withdrawals SET payout_status='review', review=$2, updated_at=$3 WHERE id=$1 AND payout_status IN ('requested','processing') RETURNING id", [
        w.id, "No result received", at(deps.now()),
      ]);
      if (r.length) await event(q, w.id, "system", "No result received. Sent to review. The USDC is held because the payout may still go through");
    });
  }
}

/* ---------- Refunds ---------- */

export async function processRefund(depositHash: string): Promise<void> {
  const d = await db();
  const [r] = await d.query("SELECT * FROM refunds WHERE deposit_hash=$1", [depositHash]);
  if (!r || !["pending", "submitted"].includes(r.status) || ms(r.not_before) > deps.now()) return;
  if (!(await takeLease("treasury", 60_000))) return;
  try {
    const [f] = await d.query("SELECT * FROM refunds WHERE deposit_hash=$1", [depositHash]);
    if (!f || !["pending", "submitted"].includes(f.status)) return;
    if (f.status === "submitted") return void (await continueRefund(f));

    const treasury = await deps.horizon.account(env().treasury.publicKey());
    if (!treasury) return void (await refundFailed(f, "The treasury account does not exist"));
    const validUntil = deps.now() + 60_000;
    const b = buildRefund(treasury.sequence, f.to_addr, BigInt(f.amount), f.memo, validUntil);
    // Stored before sending, so a crash cannot lose track of a payment that went out.
    await d.query("UPDATE refunds SET status='submitted', xdr=$2, hash=$3, valid_until=$4, attempts=attempts+1 WHERE deposit_hash=$1", [depositHash, b.xdr, b.hash, at(validUntil)]);
    await markRefund(f, "submitted", null);
    await continueRefund({ ...f, status: "submitted", xdr: b.xdr, hash: b.hash, valid_until: at(validUntil), attempts: f.attempts + 1 });
  } finally {
    await dropLease("treasury");
  }
}

async function continueRefund(r: Row): Promise<void> {
  const known = await deps.horizon.tx(r.hash);
  if (known) return known.successful ? refundConfirmed(r) : refundFailed(r, "The return payment failed on Stellar");
  const d = await db();
  if ((await deps.horizon.latestClose()) > ms(r.valid_until)) {
    if (r.attempts >= MAX_REFUND_ATTEMPTS) return refundFailed(r, "The return payment could not be sent");
    await d.query("UPDATE refunds SET status='pending', xdr=NULL, hash=NULL WHERE deposit_hash=$1", [r.deposit_hash]);
    return;
  }
  const s = await deps.horizon.submit(r.xdr);
  if (s.kind === "ok") return refundConfirmed(r);
  if (s.kind === "rejected") {
    const t = await deps.horizon.tx(r.hash);
    if (t) return t.successful ? refundConfirmed(r) : refundFailed(r, explain(s.codes));
    await d.query("UPDATE refunds SET error=$2 WHERE deposit_hash=$1", [r.deposit_hash, explain(s.codes)]);
  }
}

async function markRefund(r: Row, status: string, hash: string | null) {
  const d = await db();
  await d.query("UPDATE withdrawals SET refund_status=$3, refund_hash=COALESCE($4, refund_hash), updated_at=$5 WHERE id=$1 AND tx_hash=$2 AND payout_status IN ('failed','expired','cancelled')", [
    r.withdrawal_id, r.deposit_hash, status, hash, at(deps.now()),
  ]);
}

async function refundConfirmed(r: Row): Promise<void> {
  const d = await db();
  const u = await d.query("UPDATE refunds SET status='confirmed', error=NULL WHERE deposit_hash=$1 AND status<>'confirmed' RETURNING deposit_hash", [r.deposit_hash]);
  if (!u.length) return;
  await markRefund(r, "confirmed", r.hash);
  if (r.withdrawal_id) await event(d.query, r.withdrawal_id, "stellar", `${trimUsdc(BigInt(r.amount))} USDC returned`, { hash: r.hash, to: r.to_addr });
}

async function refundFailed(r: Row, why: string): Promise<void> {
  const d = await db();
  await d.query("UPDATE refunds SET status='failed', error=$2 WHERE deposit_hash=$1", [r.deposit_hash, why]);
  await markRefund(r, "failed", null);
  if (r.withdrawal_id) {
    await d.query("UPDATE withdrawals SET review=$2 WHERE id=$1", [r.withdrawal_id, `Return failed: ${why}`]);
    await event(d.query, r.withdrawal_id, "stellar", `The USDC could not be returned: ${why}. Sent to review`);
  }
}

/* ---------- Driving ---------- */

/** Moves one withdrawal as far as it can go right now. */
export async function advance(id: string): Promise<void> {
  const d = await db();
  const leased = await d.query("UPDATE withdrawals SET lease_until=$2 WHERE id=$1 AND (lease_until IS NULL OR lease_until < $3) RETURNING id", [id, at(deps.now() + LEASE_MS), at(deps.now())]);
  if (!leased.length) return;
  try {
    for (let i = 0; i < 4; i++) {
      const [w] = await d.query("SELECT * FROM withdrawals WHERE id=$1", [id]);
      if (!w) return;
      const before = `${w.status}|${w.onchain_status}|${w.payout_status}|${w.refund_status}`;
      if (w.status === "Pending" || (w.status === "Initiated" && ms(w.expires_at) < deps.now())) await settleOnchain(w);
      else if (w.payout_status === "queued") await requestPayout(w);
      else if (["requested", "processing", "review"].includes(w.payout_status)) await followPayout(w);
      const open = await d.query("SELECT deposit_hash FROM refunds WHERE withdrawal_id=$1 AND status IN ('pending','submitted')", [id]);
      for (const r of open) await processRefund(r.deposit_hash);
      const [n] = await d.query("SELECT * FROM withdrawals WHERE id=$1", [id]);
      if (!n || before === `${n.status}|${n.onchain_status}|${n.payout_status}|${n.refund_status}`) return;
    }
  } finally {
    await d.query("UPDATE withdrawals SET lease_until=NULL WHERE id=$1", [id]);
  }
}

const kvGet = async (key: string) => (await (await db()).query("SELECT value FROM kv WHERE key=$1", [key]))[0]?.value as string | undefined;
const kvSet = async (key: string, value: string) =>
  (await db()).query("INSERT INTO kv (key, value, updated_at) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value=$2, updated_at=$3", [key, value, at(deps.now())]);

/** Reads new treasury payments, then advances everything unfinished. */
export async function sweep(): Promise<{ ran: boolean; payments: number; advanced: number; moving: number }> {
  if (!(await takeLease("sweep", SWEEP_LEASE_MS))) return { ran: false, payments: 0, advanced: 0, moving: 0 };
  let payments = 0;
  try {
    const treasury = env().treasury.publicKey();
    const root = await deps.horizon.root();
    const oldest = String(BigInt(root.history_elder_ledger ?? 0) << 32n);
    let cursor = (await kvGet("treasury_cursor")) ?? oldest;
    if (Number(BigInt(cursor) >> 32n) > root.history_latest_ledger) cursor = oldest; // Testnet was reset
    for (let page = 0; page < 10; page++) {
      let recs = await deps.horizon.payments(treasury, cursor);
      if (recs === "gone") {
        // The saved position is older than anything Horizon keeps. Carry on from the oldest it has.
        recs = await deps.horizon.payments(treasury, oldest);
        if (recs === "gone") break;
      }
      for (const h of new Set(recs.filter((o) => o.from !== treasury).map((o) => o.transaction_hash))) {
        await renewLease("sweep", SWEEP_LEASE_MS);
        try {
          await ingest(h);
          payments++;
        } catch (e) {
          if (e instanceof HorizonDown) throw e; // try this page again next time
          console.error("could not read payment", h, e); // one odd transaction must not block the rest
        }
      }
      if (recs.length) {
        cursor = recs.at(-1)!.paging_token;
        await kvSet("treasury_cursor", cursor);
      }
      if (recs.length < 200) break;
    }
    const d = await db();
    const open = await d.query(
      `SELECT id FROM withdrawals WHERE status='Pending' OR (status='Initiated' AND expires_at < $1) OR payout_status IN ('queued','requested','processing')
       OR (payout_status='review' AND provider_receipt IS NULL AND updated_at > $2) OR refund_status IN ('pending','submitted') ORDER BY updated_at LIMIT 50`,
      [at(deps.now()), at(deps.now() - 24 * 3600_000)],
    );
    for (const w of open) {
      await renewLease("sweep", SWEEP_LEASE_MS);
      await advance(w.id).catch((e) => console.error("advance failed", w.id, e));
    }
    for (const r of await d.query("SELECT deposit_hash FROM refunds WHERE status IN ('pending','submitted') AND not_before <= $1 LIMIT 20", [at(deps.now())]))
      await processRefund(r.deposit_hash).catch((e) => console.error("refund failed", r.deposit_hash, e));
    await kvSet("last_sweep", String(deps.now()));
    const [left] = await d.query(
      "SELECT count(*)::int AS n FROM withdrawals WHERE status='Pending' OR payout_status IN ('queued','requested','processing') OR refund_status IN ('pending','submitted')",
    );
    return { ran: true, payments, advanced: open.length, moving: left!.n };
  } finally {
    await dropLease("sweep");
  }
}

export const lastSweep = async () => Number((await kvGet("last_sweep")) ?? 0);
