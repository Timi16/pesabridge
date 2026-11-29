import { TransactionBuilder, WebAuth } from "@stellar/stellar-sdk";
import { db } from "./db.ts";
import { deps } from "./deps.ts";
import { HOME_DOMAIN, PASSPHRASE, signer } from "./env.ts";
import { AppError } from "./errors.ts";
import { newToken, sha256 } from "./refs.ts";
import { assertAddress, hex } from "./stellar.ts";

const CHALLENGE_S = 300;
const SESSION_MS = 12 * 3600_000;

export async function createChallenge(address: unknown) {
  const wallet = assertAddress(address);
  const xdr = WebAuth.buildChallengeTx(signer(), wallet, HOME_DOMAIN, CHALLENGE_S, PASSPHRASE, HOME_DOMAIN);
  const hash = hex(TransactionBuilder.fromXDR(xdr, PASSPHRASE).hash());
  const d = await db();
  await d.query("DELETE FROM challenges WHERE expires_at < now()");
  await d.query("INSERT INTO challenges (hash, wallet, expires_at) VALUES ($1,$2,$3)", [hash, wallet, new Date(Date.now() + CHALLENGE_S * 1000)]);
  return { xdr, networkPassphrase: PASSPHRASE };
}

export async function verifyChallenge(signedXdr: unknown) {
  const bad = (m: string) => new AppError(401, "sign_in_failed", m);
  let wallet: string;
  let hash: string;
  try {
    const r = WebAuth.readChallengeTx(String(signedXdr), signer().publicKey(), PASSPHRASE, HOME_DOMAIN, HOME_DOMAIN);
    wallet = r.clientAccountID;
    hash = hex(r.tx.hash());
  } catch {
    throw bad("Sign-in expired or was not signed correctly. Try again.");
  }
  const d = await db();
  const used = await d.query("DELETE FROM challenges WHERE hash=$1 AND wallet=$2 AND expires_at > now() RETURNING hash", [hash, wallet]);
  if (!used.length) throw bad("This sign-in request was already used. Try again.");

  const acc = await deps.horizon.account(wallet);
  const signers = acc ? acc.signers.filter((s) => s.weight > 0) : [{ key: wallet, weight: 1, type: "ed25519_public_key" }];
  const threshold = acc ? Math.max(1, acc.thresholds.med_threshold) : 1;
  try {
    WebAuth.verifyChallengeTxThreshold(String(signedXdr), signer().publicKey(), PASSPHRASE, threshold, signers as any, HOME_DOMAIN, HOME_DOMAIN);
  } catch {
    throw bad("The signature does not match this wallet, or more signers are needed.");
  }
  const token = newToken();
  await d.query("DELETE FROM sessions WHERE expires_at < now()");
  await d.query("INSERT INTO sessions (token_hash, wallet, expires_at) VALUES ($1,$2,$3)", [sha256(token), wallet, new Date(Date.now() + SESSION_MS)]);
  return { token, wallet };
}

export async function requireWallet(req: Request): Promise<string> {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) throw new AppError(401, "signed_out", "Connect your wallet first.");
  const d = await db();
  const [s] = await d.query("SELECT wallet FROM sessions WHERE token_hash=$1 AND expires_at > now()", [sha256(token)]);
  if (!s) throw new AppError(401, "signed_out", "Your session ended. Connect your wallet again.");
  return s.wallet;
}

export async function signOut(req: Request) {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (token) await (await db()).query("DELETE FROM sessions WHERE token_hash=$1", [sha256(token)]);
}
