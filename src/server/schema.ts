export const SCHEMA = `
CREATE TABLE IF NOT EXISTS quotes (
  id text PRIMARY KEY, wallet text NOT NULL, amount text NOT NULL,
  rate text NOT NULL, rate_source text NOT NULL, rate_at timestamptz NOT NULL,
  gross_cents text NOT NULL, fee_cents text NOT NULL, rounding_cents text NOT NULL, payout_kes text NOT NULL,
  expires_at timestamptz NOT NULL, used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS withdrawals (
  id text PRIMARY KEY, reference text NOT NULL UNIQUE, wallet text NOT NULL, phone text NOT NULL,
  quote_id text NOT NULL UNIQUE REFERENCES quotes(id), amount text NOT NULL,
  rate text NOT NULL, rate_source text NOT NULL, gross_cents text NOT NULL, fee_cents text NOT NULL,
  rounding_cents text NOT NULL, payout_kes text NOT NULL, provider text NOT NULL,
  status text NOT NULL DEFAULT 'Initiated' CHECK (status IN ('Initiated','Pending','Processing','Completed','Failed','Expired','Cancelled')),
  onchain_status text NOT NULL DEFAULT 'none' CHECK (onchain_status IN ('none','submitted','rejected','failed','verified')),
  payout_status text NOT NULL DEFAULT 'none' CHECK (payout_status IN ('none','queued','requested','processing','succeeded','failed','expired','cancelled','review')),
  refund_status text NOT NULL DEFAULT 'none' CHECK (refund_status IN ('none','pending','submitted','confirmed','failed')),
  unsigned_xdr text, signed_xdr text, expected_hash text, tx_hash text UNIQUE, ledger integer, closed_at timestamptz, checks jsonb,
  payout_token text NOT NULL, provider_ref text, provider_receipt text, payout_requested_at timestamptz, payout_final_at timestamptz,
  payout_checked_at timestamptz, refund_hash text, error text, review text,
  idem_key text NOT NULL, idem_hash text NOT NULL, lease_until timestamptz,
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (wallet, idem_key),
  CONSTRAINT completed_needs_both CHECK (status <> 'Completed' OR (onchain_status = 'verified' AND payout_status = 'succeeded')),
  CONSTRAINT payout_needs_chain CHECK (payout_status = 'none' OR onchain_status = 'verified')
);
CREATE INDEX IF NOT EXISTS withdrawals_wallet ON withdrawals (wallet, created_at DESC);
CREATE TABLE IF NOT EXISTS deposits (
  tx_hash text PRIMARY KEY, withdrawal_id text REFERENCES withdrawals(id), from_addr text NOT NULL, amount text NOT NULL,
  disposition text NOT NULL, reason text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS refunds (
  deposit_hash text PRIMARY KEY REFERENCES deposits(tx_hash), withdrawal_id text REFERENCES withdrawals(id), to_addr text NOT NULL, amount text NOT NULL,
  memo text NOT NULL, status text NOT NULL DEFAULT 'pending', xdr text, hash text UNIQUE, valid_until timestamptz, attempts integer NOT NULL DEFAULT 0,
  error text, not_before timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS provider_events (
  id bigserial PRIMARY KEY, dedupe_key text NOT NULL UNIQUE, provider text NOT NULL, reference text, accepted boolean NOT NULL, reason text,
  body jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS withdrawal_events (
  id bigserial PRIMARY KEY, withdrawal_id text NOT NULL REFERENCES withdrawals(id), source text NOT NULL, message text NOT NULL, data jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_w ON withdrawal_events (withdrawal_id, id);
CREATE TABLE IF NOT EXISTS challenges (hash text PRIMARY KEY, wallet text NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash text PRIMARY KEY, wallet text NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS kv (key text PRIMARY KEY, value text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS leases (key text PRIMARY KEY, until timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS sim_payouts (
  reference text PRIMARY KEY, phone text NOT NULL, amount text NOT NULL, conversation_id text NOT NULL, callback_url text NOT NULL,
  sent integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now()
);
`;
