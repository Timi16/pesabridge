import { MIN_PAYOUT_KES, formatCents, formatUsdc, group, parseRate, parseUsdc, payoutLimitError, quote as computeQuote, trimUsdc } from "../lib/money.ts";
import { touch } from "./activity.ts";
import { db, type Row } from "./db.ts";
import { assertTestnet, deps } from "./deps.ts";
import { MAX_OPEN_PER_WALLET, PASSPHRASE, QUOTE_TTL_MS, SIGN_TTL_MS, env } from "./env.ts";
import { advance, applyRejection, event, ingest } from "./engine.ts";
import { AppError } from "./errors.ts";
import { provider } from "./providers/index.ts";
import { maskPhone, newId, newReference, newToken, normalisePhone, sha256 } from "./refs.ts";
import { buildWithdrawal, checkSigned, readiness } from "./stellar.ts";
import { toStroops } from "./verify.ts";

const at = (n: number) => new Date(n);

export async function createQuote(wallet: string, amount: unknown) {
  const p = parseUsdc(String(amount ?? ""));
  if (!p.ok) throw new AppError(400, "bad_amount", p.error);
  const r = await deps.rate().catch(() => {
    throw new AppError(503, "no_rate", "The exchange rate is unavailable right now. Try again in a minute.");
  });
  const q = computeQuote(p.stroops, parseRate(r.rate));
  const limit = payoutLimitError(q.payoutKes);
  if (limit) throw new AppError(400, q.payoutKes < MIN_PAYOUT_KES ? "too_small" : "too_large", limit);
  const id = newId();
  const expires = deps.now() + QUOTE_TTL_MS;
  await (await db()).query(
    "INSERT INTO quotes (id, wallet, amount, rate, rate_source, rate_at, gross_cents, fee_cents, rounding_cents, payout_kes, expires_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
    [id, wallet, p.stroops.toString(), r.rate, r.source, r.fetchedAt, q.grossCents.toString(), q.feeCents.toString(), q.roundingCents.toString(), q.payoutKes.toString(), at(expires), at(deps.now())],
  );
  return {
    id, amount: formatUsdc(p.stroops, 7), rate: r.rate, rateSource: r.source, gross: formatCents(q.grossCents), fee: formatCents(q.feeCents),
    rounding: formatCents(q.roundingCents), payoutKes: group(q.payoutKes), expiresAt: at(expires).toISOString(),
  };
}

export async function createWithdrawal(wallet: string, input: { quoteId?: unknown; phone?: unknown }, idemKey: string | null) {
  if (!idemKey || idemKey.length < 8 || idemKey.length > 100) throw new AppError(400, "no_key", "Missing Idempotency-Key.");
  const phone = normalisePhone(String(input.phone ?? ""));
  if (!phone) throw new AppError(400, "bad_phone", "Enter a Kenyan mobile number, for example 0708 374 149.");
  const quoteId = String(input.quoteId ?? "");
  const idemHash = sha256(`${quoteId}|${phone}`);
  const d = await db();

  const replay = async () => {
    const [w] = await d.query("SELECT * FROM withdrawals WHERE wallet=$1 AND idem_key=$2", [wallet, idemKey]);
    if (!w) return null;
    if (w.idem_hash !== idemHash) throw new AppError(409, "key_reused", "This request was already used with different details.");
    return w;
  };
  const again = await replay();
  if (again) return detail(again);

  await assertTestnet();
  const [q] = await d.query("SELECT * FROM quotes WHERE id=$1 AND wallet=$2", [quoteId, wallet]);
  if (!q) throw new AppError(404, "no_quote", "That quote does not exist. Get a new one.");
  if (q.used_at) throw new AppError(409, "quote_used", "That quote was already used. Get a new one.");
  if (new Date(q.expires_at).getTime() <= deps.now()) throw new AppError(409, "quote_expired", "The rate has expired. Get a new quote.");

  const [open] = await d.query("SELECT count(*)::int AS n FROM withdrawals WHERE wallet=$1 AND status IN ('Initiated','Pending')", [wallet]);
  if (open!.n >= MAX_OPEN_PER_WALLET) {
    // Make room by closing the oldest request that was never sent. If it is somehow paid later, the USDC is returned.
    const dropped = await d.tx(async (t) => {
      const [old] = await t("SELECT id FROM withdrawals WHERE wallet=$1 AND status='Initiated' AND signed_xdr IS NULL ORDER BY created_at LIMIT 1 FOR UPDATE", [wallet]);
      if (!old) return false;
      await t("UPDATE withdrawals SET status='Cancelled', error=$2, updated_at=$3 WHERE id=$1", [old.id, "Closed because a newer withdrawal was started. Nothing was sent.", at(deps.now())]);
      await event(t, old.id, "system", "Closed: a newer withdrawal was started");
      return true;
    });
    if (!dropped) throw new AppError(429, "too_many", "You have payments still being checked. Wait for one to finish.");
  }

  const acc = await deps.horizon.account(wallet);
  const ready = readiness(acc);
  if (!ready.exists) throw new AppError(400, "no_account", "This wallet does not exist on Testnet yet. Get test USDC first.");
  if (!ready.trustline || !ready.authorized) throw new AppError(400, "no_trustline", "This wallet cannot hold USDC yet. Get test USDC first.");
  if (toStroops(ready.spendable) < BigInt(q.amount)) throw new AppError(400, "insufficient", `You have ${formatUsdc(toStroops(ready.spendable))} USDC available.`);
  if (!ready.canPayFee) throw new AppError(400, "no_xlm", "This wallet needs a little more XLM for the network fee.");

  const id = newId();
  const reference = newReference();
  const expires = Math.floor((deps.now() + SIGN_TTL_MS) / 1000) * 1000;
  const b = buildWithdrawal(wallet, acc!.sequence, BigInt(q.amount), reference, expires);
  try {
    await d.tx(async (t) => {
      const used = await t("UPDATE quotes SET used_at=$2 WHERE id=$1 AND used_at IS NULL RETURNING id", [quoteId, at(deps.now())]);
      if (!used.length) throw new AppError(409, "quote_used", "That quote was already used. Get a new one.");
      await t(
        `INSERT INTO withdrawals (id, reference, wallet, phone, quote_id, amount, rate, rate_source, gross_cents, fee_cents, rounding_cents, payout_kes, provider,
           unsigned_xdr, expected_hash, payout_token, idem_key, idem_hash, expires_at, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$20)`,
        [id, reference, wallet, phone, quoteId, q.amount, q.rate, q.rate_source, q.gross_cents, q.fee_cents, q.rounding_cents, q.payout_kes, env().provider, b.xdr, b.hash, newToken(), idemKey, idemHash, at(expires), at(deps.now())],
      );
      await event(t, id, "user", "Withdrawal created");
    });
  } catch (e) {
    const w = await replay(); // lost a race with an identical request
    if (w) return detail(w);
    throw e;
  }
  return detail(await own(wallet, id));
}

async function own(wallet: string, id: string): Promise<Row> {
  touch();
  const [w] = /^[0-9a-f-]{36}$/.test(id) ? await (await db()).query("SELECT * FROM withdrawals WHERE id=$1 AND wallet=$2", [id, wallet]) : [];
  if (!w) throw new AppError(404, "not_found", "That withdrawal does not exist.");
  return w;
}

export async function submitWithdrawal(wallet: string, id: string, signedXdr: unknown) {
  const w = await own(wallet, id);
  if (w.status === "Pending" || w.onchain_status === "verified") return getWithdrawal(wallet, id); // a repeated submit
  if (w.status !== "Initiated") throw new AppError(409, "closed", `This withdrawal is already ${w.status.toLowerCase()}.`);
  if (new Date(w.expires_at).getTime() <= deps.now()) throw new AppError(409, "expired", "The time to sign has passed. Start a new withdrawal.");
  checkSigned(signedXdr, w.expected_hash);
  await assertTestnet();
  const d = await db();
  // The hash and signed transaction are saved before anything is sent.
  const claimed = await d.tx(async (q) => {
    const r = await q("UPDATE withdrawals SET status='Pending', onchain_status='submitted', signed_xdr=$2, error=NULL, updated_at=$3 WHERE id=$1 AND status='Initiated' AND expected_hash=$4 RETURNING id", [
      id, String(signedXdr), at(deps.now()), w.expected_hash,
    ]);
    if (r.length) await event(q, id, "user", "You signed", { hash: w.expected_hash });
    return r.length > 0;
  });
  if (claimed) {
    const s = await deps.horizon.submit(String(signedXdr));
    if (s.kind === "ok") await ingest(s.hash).catch(() => {});
    else if (s.kind === "rejected") await applyRejection(id, w.expected_hash, s.codes).catch(() => {});
    else await event(d.query, id, "system", "Stellar did not answer in time. Checking");
  }
  return getWithdrawal(wallet, id);
}

/** A fresh transaction when the old one was rejected or never sent. */
export async function rebuildWithdrawal(wallet: string, id: string) {
  const w = await own(wallet, id);
  if (w.status !== "Initiated") throw new AppError(409, "closed", `This withdrawal is already ${w.status.toLowerCase()}.`);
  if (new Date(w.expires_at).getTime() <= deps.now()) throw new AppError(409, "expired", "The time to sign has passed. Start a new withdrawal.");
  const acc = await deps.horizon.account(wallet);
  if (!acc) throw new AppError(400, "no_account", "This wallet does not exist on Testnet.");
  const b = buildWithdrawal(wallet, acc.sequence, BigInt(w.amount), w.reference, new Date(w.expires_at).getTime());
  await (await db()).query("UPDATE withdrawals SET unsigned_xdr=$2, expected_hash=$3, signed_xdr=NULL, updated_at=$4 WHERE id=$1 AND status='Initiated'", [id, b.xdr, b.hash, at(deps.now())]);
  return detail(await own(wallet, id));
}

export async function cancelWithdrawal(wallet: string, id: string) {
  await own(wallet, id);
  const d = await db();
  await d.tx(async (q) => {
    const r = await q("UPDATE withdrawals SET status='Cancelled', updated_at=$2 WHERE id=$1 AND status='Initiated' RETURNING id", [id, at(deps.now())]);
    if (!r.length) throw new AppError(409, "too_late", "This withdrawal has already been sent, so it cannot be cancelled.");
    await event(q, id, "user", "Cancelled by you");
  });
  return detail(await own(wallet, id));
}

export async function getWithdrawal(wallet: string, id: string) {
  await own(wallet, id);
  await advance(id).catch((e) => console.error("advance failed", id, e)); // show what we know even if Stellar is down
  return detail(await own(wallet, id));
}

export async function listWithdrawals(wallet: string, status: string | null) {
  const rows = status
    ? await (await db()).query("SELECT * FROM withdrawals WHERE wallet=$1 AND status=$2 ORDER BY created_at DESC LIMIT 100", [wallet, status])
    : await (await db()).query("SELECT * FROM withdrawals WHERE wallet=$1 ORDER BY created_at DESC LIMIT 100", [wallet]);
  return rows.map(summary);
}

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

function whereIsUsdc(w: Row): string {
  if (w.onchain_status !== "verified") return w.status === "Pending" ? "On its way through Stellar Testnet" : "Still in your wallet";
  if (w.refund_status === "confirmed") return "Back in your wallet";
  if (w.refund_status === "pending" || w.refund_status === "submitted") return "Being returned to your wallet";
  if (w.refund_status === "failed") return "In the PesaBridge treasury, waiting for review";
  if (w.status === "Completed") return "With PesaBridge, exchanged for the payout";
  return "PesaBridge treasury, on Stellar Testnet";
}

function summary(w: Row) {
  const p = provider(w.provider);
  return {
    id: w.id, reference: w.reference, status: w.status, createdAt: iso(w.created_at), expiresAt: iso(w.expires_at),
    amount: trimUsdc(BigInt(w.amount)), rate: w.rate, rateSource: w.rate_source, gross: formatCents(BigInt(w.gross_cents)), fee: formatCents(BigInt(w.fee_cents)),
    rounding: formatCents(BigInt(w.rounding_cents)), payoutKes: group(BigInt(w.payout_kes)), phone: maskPhone(w.phone),
    onchain: { layer: "Stellar Testnet", status: w.onchain_status, hash: w.tx_hash, ledger: w.ledger, at: iso(w.closed_at) },
    payout: { layer: p.label, simulated: p.id === "simulator", status: w.payout_status, providerRef: w.provider_ref, receipt: w.provider_receipt, requestedAt: iso(w.payout_requested_at), finalAt: iso(w.payout_final_at) },
    refund: { status: w.refund_status, hash: w.refund_hash },
    whereIsUsdc: whereIsUsdc(w), error: w.error, review: w.review,
  };
}

async function detail(w: Row) {
  const events = await (await db()).query("SELECT source, message, created_at FROM withdrawal_events WHERE withdrawal_id=$1 ORDER BY id", [w.id]);
  return {
    ...summary(w),
    phoneFull: "0" + w.phone.slice(3),
    treasury: env().treasury.publicKey(),
    toSign: w.status === "Initiated" ? { xdr: w.unsigned_xdr, networkPassphrase: PASSPHRASE } : null,
    checks: w.checks ?? null,
    events: events.map((e) => ({ source: e.source, message: e.message, at: iso(e.created_at) })),
  };
}

export type WithdrawalDetail = Awaited<ReturnType<typeof getWithdrawal>>;
export type WithdrawalSummary = ReturnType<typeof summary>;
