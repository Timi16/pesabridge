import { Keypair, Networks } from "@stellar/stellar-sdk";

const required = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set. Run: npm run setup`);
  return v;
};

export const PASSPHRASE = Networks.TESTNET;
export const HORIZON = "https://horizon-testnet.stellar.org";
export const FRIENDBOT = "https://friendbot.stellar.org";
export const USDC_CODE = "USDC";
export const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const DARAJA = "https://sandbox.safaricom.co.ke";
export const HOME_DOMAIN = "pesabridge.example";

export const QUOTE_TTL_MS = 5 * 60_000;
export const SIGN_TTL_MS = 10 * 60_000;
export const MAX_FEE_STROOPS = "10000"; // 0.001 XLM per operation
export const MAX_OPEN_PER_WALLET = 3;

export type ProviderId = "simulator" | "daraja";

let cached: ReturnType<typeof load> | null = null;

function load() {
  const provider = (process.env.PAYOUT_PROVIDER ?? "simulator") as ProviderId;
  if (provider !== "simulator" && provider !== "daraja") throw new Error("PAYOUT_PROVIDER must be simulator or daraja");
  const publicUrl = (process.env.PUBLIC_URL ?? "http://localhost:4010").replace(/\/$/, "");
  // Payout results go to the Neon Function when there is one: it has a public https address even when the app does not.
  const { NEON_BRANCH_ID, NEON_FUNCTION_HOST_SUFFIX } = process.env;
  const useFunction = !!process.env.DATABASE_URL && !!NEON_BRANCH_ID && !!NEON_FUNCTION_HOST_SUFFIX && process.env.PAYOUT_CALLBACKS !== "app";
  const callbackUrl = useFunction ? `https://${NEON_BRANCH_ID}-payouts${NEON_FUNCTION_HOST_SUFFIX}` : publicUrl;
  if (provider === "daraja" && !callbackUrl.startsWith("https://")) throw new Error("Daraja needs a public https address to deliver results to");
  return {
    provider,
    publicUrl,
    callbackUrl,
    treasury: Keypair.fromSecret(required("TREASURY_SECRET")),
    stuckAfterMs: Number(process.env.STUCK_AFTER_MS ?? 10 * 60_000),
    refundHoldMs: Number(process.env.REFUND_HOLD_MS ?? 8_000),
    daraja: {
      key: process.env.DARAJA_CONSUMER_KEY ?? "",
      secret: process.env.DARAJA_CONSUMER_SECRET ?? "",
      initiator: process.env.DARAJA_INITIATOR_NAME ?? "",
      password: process.env.DARAJA_INITIATOR_PASSWORD ?? "",
      shortcode: process.env.DARAJA_SHORTCODE ?? "",
    },
  };
}

export const env = () => (cached ??= load());
export const signer = () => Keypair.fromSecret(required("AUTH_SIGNING_SECRET"));
export const cronSecret = () => required("CRON_SECRET");
