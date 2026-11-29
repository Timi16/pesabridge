import { HORIZON } from "./env.ts";

export class HorizonDown extends Error {}

export type HTx = {
  hash: string; successful: boolean; ledger: number; created_at: string; memo_type: string; memo?: string;
  source_account: string; fee_account: string; inner_transaction?: { hash: string }; fee_bump_transaction?: { hash: string };
};
export type HOp = Record<string, any> & { id: string; type: string; transaction_hash: string; transaction_successful: boolean; paging_token: string };
export type HAccount = {
  id: string; sequence: string; subentry_count: number; num_sponsoring: number; num_sponsored: number;
  balances: { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string; selling_liabilities?: string; buying_liabilities?: string; limit?: string; is_authorized?: boolean }[];
  thresholds: { low_threshold: number; med_threshold: number; high_threshold: number };
  signers: { key: string; weight: number; type: string }[];
};

async function get(path: string): Promise<any | null> {
  let last: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(HORIZON + path, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
      if (r.status === 404) return null;
      if (r.status === 410) return { gone: true };
      if (r.ok) return await r.json();
      last = new Error(`Horizon ${r.status}`);
      if (r.status === 429 && Number(r.headers.get("retry-after")) > 3) break;
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, 300 * 2 ** i));
  }
  throw new HorizonDown(`Stellar Testnet is not responding (${(last as Error)?.message})`);
}

export type SubmitResult =
  | { kind: "ok"; hash: string }
  | { kind: "rejected"; codes: string[] } // Horizon answered. The caller must still check the ledger by hash.
  | { kind: "unknown" };

export const horizon = {
  root: () => get("/") as Promise<{ network_passphrase: string; history_latest_ledger: number; history_elder_ledger: number }>,
  account: (id: string) => get(`/accounts/${id}`) as Promise<HAccount | null>,
  tx: (hash: string) => get(`/transactions/${hash}`) as Promise<HTx | null>,
  ops: async (hash: string) => ((await get(`/transactions/${hash}/operations?limit=200`))?._embedded.records ?? []) as HOp[],
  latestClose: async () => new Date((await get("/ledgers?order=desc&limit=1"))._embedded.records[0].closed_at).getTime(),
  payments: async (account: string, cursor: string): Promise<HOp[] | "gone"> => {
    const r = await get(`/accounts/${account}/payments?order=asc&limit=200&cursor=${encodeURIComponent(cursor)}`);
    if (r?.gone) return "gone";
    return (r?._embedded.records ?? []) as HOp[];
  },
  submit: async (xdr: string): Promise<SubmitResult> => {
    try {
      const r = await fetch(`${HORIZON}/transactions`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ tx: xdr }),
        signal: AbortSignal.timeout(35_000),
      });
      const b = (await r.json().catch(() => null)) as any;
      if (r.ok) return { kind: "ok", hash: b.hash };
      const c = b?.extras?.result_codes;
      if (r.status === 400 && c) return { kind: "rejected", codes: [c.inner_transaction ?? c.transaction, ...(c.operations ?? [])].filter(Boolean) };
      if (r.status === 400) return { kind: "rejected", codes: ["tx_malformed"] };
      return { kind: "unknown" };
    } catch {
      return { kind: "unknown" };
    }
  },
};

export type Horizon = typeof horizon;

const PLAIN: Record<string, string> = {
  op_underfunded: "Your wallet did not have enough USDC when the payment ran.",
  op_src_no_trust: "Your wallet does not hold USDC yet.",
  op_no_trust: "The receiving account cannot hold USDC.",
  op_src_not_authorized: "Your wallet is not authorised to send USDC.",
  op_not_authorized: "The receiving account is not authorised to hold USDC.",
  op_line_full: "The receiving account has reached its USDC limit.",
  op_no_destination: "The receiving account does not exist on Testnet.",
  op_low_reserve: "Your wallet does not have enough XLM for this.",
  op_too_few_offers: "There was not enough test USDC on the Testnet exchange. Try again.",
  op_over_source_max: "The Testnet exchange price moved. Try again.",
  tx_bad_seq: "Your wallet made another transaction first. Sign again.",
  tx_bad_auth: "The signature did not match this wallet, or more signers are needed.",
  op_bad_auth: "More signatures are needed from this wallet.",
  tx_insufficient_balance: "Your wallet does not have enough XLM for the network fee.",
  tx_insufficient_fee: "The Stellar network is busy. Try again.",
  tx_too_late: "The signing window closed before the payment arrived.",
  tx_no_account: "This wallet does not exist on Testnet yet.",
  tx_malformed: "Stellar could not read this transaction.",
};
export function explain(codes: string[]): string {
  const c = codes.find((x) => !["op_success", "tx_failed", "tx_fee_bump_inner_failed"].includes(x)) ?? codes[0] ?? "";
  return PLAIN[c] ?? `Stellar did not accept the transaction (${c || "no reason given"}).`;
}
