import { X509Certificate, constants, publicEncrypt } from "node:crypto";
import { deps } from "../deps.ts";
import { DARAJA, env } from "../env.ts";
import { DARAJA_SANDBOX_CERT } from "./darajaCert.ts";
import type { CreateResult, FinalStatus, PayoutProvider, PayoutRequest, ProviderUpdate } from "./types.ts";

let token: { value: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && token.until > deps.now()) return token.value;
  const { key, secret } = env().daraja;
  const r = await deps.fetch(`${DARAJA}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: "Basic " + Buffer.from(`${key}:${secret}`).toString("base64") },
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`Daraja token ${r.status}`);
  const b = (await r.json()) as { access_token: string; expires_in: string };
  token = { value: b.access_token, until: deps.now() + (Number(b.expires_in) - 120) * 1000 };
  return token.value;
}

/** The initiator password, encrypted with Safaricom's published sandbox certificate. */
export function securityCredential(): string {
  const cert = new X509Certificate(DARAJA_SANDBOX_CERT);
  return publicEncrypt({ key: cert.publicKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(env().daraja.password)).toString("base64");
}

async function post(pathname: string, body: unknown): Promise<{ status: number; body: any }> {
  const r = await deps.fetch(DARAJA + pathname, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(40_000),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

const CODES: Record<string, string> = {
  "1": "the payout account was short of test funds",
  "2": "the amount is below the M-Pesa minimum",
  "3": "the amount is above the M-Pesa maximum",
  "4": "it would exceed the daily limit",
  "8": "it would exceed the recipient's balance limit",
  "2001": "the sandbox initiator details were refused",
  "2040": "the number is not registered for M-Pesa",
  SFC_IC0003: "the number does not exist on M-Pesa",
};

export function parseDaraja(body: unknown): ProviderUpdate | null {
  const r = (body as any)?.Result;
  if (!r || typeof r !== "object" || r.ResultCode === undefined) return null;
  const list = r.ResultParameters?.ResultParameter;
  const params: Record<string, any> = Object.fromEntries((Array.isArray(list) ? list : list ? [list] : []).map((p: any) => [p.Key, p.Value]));
  const code = String(r.ResultCode);
  const base = { providerRef: r.ConversationID as string | undefined, reference: r.OriginatorConversationID as string | undefined };
  if (params.TransactionStatus !== undefined) {
    const s = String(params.TransactionStatus).toLowerCase();
    const map: Record<string, FinalStatus> = { completed: "succeeded", failed: "failed", declined: "failed", cancelled: "cancelled", expired: "expired" };
    const status = map[s] ?? "processing";
    return { ...base, viaStatusQuery: true, status, reason: String(params.TransactionStatus), amount: params.Amount?.toString(), receipt: params.ReceiptNo };
  }
  if (code === "0") return { ...base, status: "succeeded", reason: String(r.ResultDesc ?? ""), amount: params.TransactionAmount?.toString(), receipt: params.TransactionReceipt ?? r.TransactionID };
  return { ...base, status: "failed", reason: CODES[code] ?? String(r.ResultDesc ?? `code ${code}`) };
}

export const daraja: PayoutProvider = {
  id: "daraja",
  label: "M-Pesa, Daraja sandbox",
  source: "provider",
  async create(r: PayoutRequest): Promise<CreateResult> {
    const d = env().daraja;
    let res;
    try {
      res = await post("/mpesa/b2c/v3/paymentrequest", {
        OriginatorConversationID: r.reference, InitiatorName: d.initiator, SecurityCredential: securityCredential(), CommandID: "BusinessPayment",
        Amount: r.payoutKes, PartyA: d.shortcode, PartyB: r.phone, Remarks: "PesaBridge sandbox", Occassion: "Withdrawal",
        ResultURL: `${r.callbackBase}/result`, QueueTimeOutURL: `${r.callbackBase}/timeout`,
      });
    } catch {
      return { kind: "unknown" };
    }
    if (res.status === 200 && String(res.body?.ResponseCode) === "0") return { kind: "accepted", providerRef: res.body.ConversationID };
    if (/duplicate/i.test(res.body?.errorMessage ?? "")) return { kind: "duplicate" };
    if (res.status >= 500 || res.status === 429 || res.status === 401) return { kind: "unknown" };
    return { kind: "refused", reason: res.body?.errorMessage ?? res.body?.ResponseDescription ?? `Daraja answered ${res.status}` };
  },
  async chase(r) {
    const d = env().daraja;
    try {
      await post("/mpesa/transactionstatus/v1/query", {
        Initiator: d.initiator, SecurityCredential: securityCredential(), CommandID: "TransactionStatusQuery", OriginatorConversationID: r.reference,
        PartyA: d.shortcode, IdentifierType: "4", Remarks: "Status", Occasion: "Status",
        ResultURL: `${r.callbackBase}/result`, QueueTimeOutURL: `${r.callbackBase}/timeout`,
      });
    } catch {
      /* asked again on the next pass */
    }
    return null; // the answer comes by callback
  },
  parse: parseDaraja,
};
