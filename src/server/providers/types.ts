export type PayoutRequest = { reference: string; payoutKes: string; phone: string; callbackBase: string };

export type CreateResult =
  | { kind: "accepted"; providerRef: string }
  | { kind: "duplicate" } // already created by an earlier attempt
  | { kind: "refused"; reason: string }
  | { kind: "unknown" }; // we cannot tell; retry with the same reference

export type FinalStatus = "succeeded" | "failed" | "expired" | "cancelled";
export type ProviderUpdate = {
  status: FinalStatus | "processing";
  reason: string;
  amount?: string;
  receipt?: string;
  providerRef?: string;
  reference?: string;
  /** Answers to our own status question carry the provider's identifiers, not ours. */
  viaStatusQuery?: boolean;
};

export interface PayoutProvider {
  id: "simulator" | "daraja";
  label: string;
  source: "simulator" | "provider";
  create(r: PayoutRequest): Promise<CreateResult>;
  /** Ask for the status of a payout with no result yet. The answer may arrive by callback instead. */
  chase(r: PayoutRequest & { providerRef: string | null }): Promise<ProviderUpdate | null>;
  parse(body: unknown): ProviderUpdate | null;
}
