/** Creates Testnet keys in .env if missing, and prepares the treasury to hold USDC. Never overwrites a value. */
import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { Keypair, Operation, TransactionBuilder, Account, Asset, Networks } from "@stellar/stellar-sdk";

if (!existsSync(".env")) writeFileSync(".env", "");
const has = (k: string) => new RegExp(`^${k}=.+$`, "m").test(readFileSync(".env", "utf8"));
const read = (k: string) => new RegExp(`^${k}=(.+)$`, "m").exec(readFileSync(".env", "utf8"))?.[1]?.trim();
const add = (k: string, v: string) => {
  if (has(k)) return;
  appendFileSync(".env", `${k}=${v}\n`);
  console.log(`added ${k}`);
};
if (!has("TREASURY_SECRET")) appendFileSync(".env", "\n# PesaBridge (Stellar Testnet only)\n");
add("TREASURY_SECRET", Keypair.random().secret());
add("AUTH_SIGNING_SECRET", Keypair.random().secret());
add("CRON_SECRET", randomBytes(24).toString("base64url"));
add("PAYOUT_PROVIDER", "simulator");
add("PUBLIC_URL", "http://localhost:4010");
chmodSync(".env", 0o600);

const H = "https://horizon-testnet.stellar.org";
const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
const k = Keypair.fromSecret(read("TREASURY_SECRET")!);
const account = async () => {
  const r = await fetch(`${H}/accounts/${k.publicKey()}`);
  return r.ok ? ((await r.json()) as any) : null;
};
let acc = await account();
if (!acc) {
  await fetch(`https://friendbot.stellar.org?addr=${k.publicKey()}`);
  acc = await account();
  if (!acc) throw new Error("Friendbot did not fund the treasury. Run this again.");
  console.log("treasury funded with test XLM");
}
if (!acc.balances.some((b: any) => b.asset_issuer === USDC.getIssuer())) {
  const t = new TransactionBuilder(new Account(k.publicKey(), acc.sequence), { fee: "10000", networkPassphrase: Networks.TESTNET }).addOperation(Operation.changeTrust({ asset: USDC })).setTimeout(120).build();
  t.sign(k);
  const r = await fetch(`${H}/transactions`, { method: "POST", body: new URLSearchParams({ tx: t.toXDR() }) });
  if (!r.ok) throw new Error(`trustline failed: ${await r.text()}`);
  console.log("treasury accepts test USDC");
}
console.log(`treasury ${k.publicKey()}`);
