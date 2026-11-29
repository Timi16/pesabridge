import { Account, Asset, FeeBumpTransaction, Memo, Operation, StrKey, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { MAX_FEE_STROOPS, PASSPHRASE, USDC_CODE, USDC_ISSUER, env } from "./env.ts";
import { AppError } from "./errors.ts";
import type { HAccount } from "./horizon.ts";
import { fromStroops, toStroops } from "./verify.ts";

export const USDC = new Asset(USDC_CODE, USDC_ISSUER);
export const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

export function assertAddress(a: unknown): string {
  if (typeof a === "string" && StrKey.isValidContract(a)) throw new AppError(400, "contract_wallet", "Contract wallets are not supported yet. Use a wallet whose address starts with G.");
  if (typeof a !== "string" || !StrKey.isValidEd25519PublicKey(a)) throw new AppError(400, "bad_address", "That is not a valid Stellar address.");
  return a;
}

export type Readiness = {
  exists: boolean; trustline: boolean; authorized: boolean;
  usdc: string; spendable: string; xlm: string; spendableXlm: string; canPayFee: boolean;
};

const max0 = (n: bigint) => (n > 0n ? n : 0n);

export function readiness(acc: HAccount | null): Readiness {
  if (!acc) return { exists: false, trustline: false, authorized: false, usdc: "0.0000000", spendable: "0.0000000", xlm: "0.0000000", spendableXlm: "0.0000000", canPayFee: false };
  const line = acc.balances.find((b) => b.asset_code === USDC_CODE && b.asset_issuer === USDC_ISSUER);
  const native = acc.balances.find((b) => b.asset_type === "native")!;
  const reserve = BigInt(2 + acc.subentry_count + acc.num_sponsoring - acc.num_sponsored) * 5_000_000n;
  const freeXlm = max0(toStroops(native.balance) - reserve - toStroops(native.selling_liabilities ?? "0"));
  const usdc = line ? toStroops(line.balance) : 0n;
  return {
    exists: true,
    trustline: !!line,
    authorized: line ? line.is_authorized !== false : false,
    usdc: fromStroops(usdc),
    spendable: fromStroops(line ? max0(usdc - toStroops(line.selling_liabilities ?? "0")) : 0n),
    xlm: native.balance,
    spendableXlm: fromStroops(freeXlm),
    canPayFee: freeXlm >= BigInt(MAX_FEE_STROOPS),
  };
}

export type Built = { xdr: string; hash: string };
const built = (t: Transaction): Built => ({ xdr: t.toXDR(), hash: hex(t.hash()) });

export function buildWithdrawal(wallet: string, sequence: string, stroops: bigint, reference: string, notAfterMs: number): Built {
  return built(
    new TransactionBuilder(new Account(wallet, sequence), {
      fee: MAX_FEE_STROOPS, networkPassphrase: PASSPHRASE, memo: Memo.text(reference),
      timebounds: { minTime: 0, maxTime: Math.floor(notAfterMs / 1000) },
    })
      .addOperation(Operation.payment({ destination: env().treasury.publicKey(), asset: USDC, amount: fromStroops(stroops) }))
      .build(),
  );
}

export function buildOnboarding(wallet: string, sequence: string, needsTrust: boolean, usdc: string, maxXlm: string): Built {
  const b = new TransactionBuilder(new Account(wallet, sequence), { fee: MAX_FEE_STROOPS, networkPassphrase: PASSPHRASE });
  if (needsTrust) b.addOperation(Operation.changeTrust({ asset: USDC }));
  b.addOperation(Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax: maxXlm, destination: wallet, destAsset: USDC, destAmount: usdc, path: [] }));
  return built(b.setTimeout(180).build());
}

export function buildRefund(sequence: string, to: string, stroops: bigint, memo: string, notAfterMs: number): Built {
  const t = new TransactionBuilder(new Account(env().treasury.publicKey(), sequence), {
    fee: MAX_FEE_STROOPS, networkPassphrase: PASSPHRASE, memo: Memo.text(memo),
    timebounds: { minTime: 0, maxTime: Math.floor(notAfterMs / 1000) },
  })
    .addOperation(Operation.payment({ destination: to, asset: USDC, amount: fromStroops(stroops) }))
    .build();
  t.sign(env().treasury);
  return built(t);
}

/** The signed transaction must be exactly the one we built, plus signatures. */
export function checkSigned(signedXdr: unknown, expectedHash: string): Transaction {
  let t: Transaction | FeeBumpTransaction;
  try {
    t = TransactionBuilder.fromXDR(String(signedXdr), PASSPHRASE);
  } catch {
    throw new AppError(400, "bad_xdr", "The wallet returned something that is not a Stellar transaction.");
  }
  if (t instanceof FeeBumpTransaction) throw new AppError(400, "fee_bump", "Fee-bump transactions are not supported here. Sign the original transaction.");
  if (hex(t.hash()) !== expectedHash) throw new AppError(400, "altered", "The signed transaction is not the one you reviewed. Check that your wallet is on Testnet, then try again.");
  if (t.signatures.length === 0) throw new AppError(400, "unsigned", "The wallet did not sign the transaction.");
  return t;
}
