import { FRIENDBOT, env } from "./env.ts";
import { deps } from "./deps.ts";
import { AppError } from "./errors.ts";
import { explain } from "./horizon.ts";
import { buildOnboarding, checkSigned, readiness } from "./stellar.ts";
import { TransactionBuilder } from "@stellar/stellar-sdk";
import { PASSPHRASE } from "./env.ts";
import { hex } from "./stellar.ts";

/** Testnet only: create the account if needed, then offer one transaction that accepts USDC and swaps XLM for it. */
export async function prepareTestUsdc(wallet: string) {
  let acc = await deps.horizon.account(wallet);
  if (!acc) {
    await deps.fetch(`${FRIENDBOT}?addr=${wallet}`, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
    acc = await deps.horizon.account(wallet);
    if (!acc) throw new AppError(503, "friendbot", "The Testnet faucet is busy. Try again in a minute.");
  }
  const r = readiness(acc);
  if (Number(r.spendableXlm) < 60) throw new AppError(400, "low_xlm", "This wallet needs about 60 test XLM to swap for USDC.");
  const b = buildOnboarding(wallet, acc.sequence, !r.trustline, "25", "60");
  return { xdr: b.xdr, networkPassphrase: PASSPHRASE };
}

export async function submitTestUsdc(wallet: string, signedXdr: unknown) {
  let hash: string;
  try {
    const t = TransactionBuilder.fromXDR(String(signedXdr), PASSPHRASE) as any;
    if (t.source !== wallet || !t.operations.every((o: any) => o.type === "changeTrust" || (o.type === "pathPaymentStrictReceive" && o.destination === wallet))) throw 0;
    hash = hex(t.hash());
  } catch {
    throw new AppError(400, "altered", "That is not the transaction we prepared.");
  }
  checkSigned(signedXdr, hash);
  const s = await deps.horizon.submit(String(signedXdr));
  if (s.kind === "rejected") throw new AppError(400, "rejected", explain(s.codes));
  if (s.kind === "unknown" && !(await deps.horizon.tx(hash))) throw new AppError(503, "unknown", "Stellar did not answer in time. Check your balance in a moment.");
  return accountFor(wallet);
}

export async function accountFor(wallet: string) {
  return { wallet, ...readiness(await deps.horizon.account(wallet)), treasury: env().treasury.publicKey() };
}
