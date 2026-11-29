/** All money is integer: USDC in stroops (10^-7), KES in cents, rates in millionths of a shilling. */
export const STROOPS = 10_000_000n;
const RATE_SCALE = 1_000_000n;

/** M-Pesa B2C limits published by Safaricom, in whole shillings. */
export const MIN_PAYOUT_KES = 10n;
export const MAX_PAYOUT_KES = 250_000n;
export const MIN_USDC = STROOPS;
export const FEE_BPS = 100n; // simulated 1%

export type Parsed = { ok: true; stroops: bigint } | { ok: false; error: string };

export function parseUsdc(input: string): Parsed {
  const raw = input.trim();
  if (raw === "") return { ok: false, error: "Enter an amount to see the payout" };
  if (raw.includes(",")) return { ok: false, error: "Use a full stop for decimals, no commas" };
  const m = /^(\d{1,12})(?:\.(\d*))?$/.exec(raw);
  if (!m) return { ok: false, error: "Use digits only, for example 10.50" };
  const frac = m[2] ?? "";
  if (frac.length > 7) return { ok: false, error: "USDC has at most 7 decimal places" };
  const stroops = BigInt(m[1]!) * STROOPS + BigInt(frac.padEnd(7, "0"));
  if (stroops < MIN_USDC) return { ok: false, error: "The smallest withdrawal is 1 USDC" };
  return { ok: true, stroops };
}

export function formatUsdc(stroops: bigint, decimals = 2): string {
  const whole = stroops / STROOPS;
  const frac = (stroops % STROOPS).toString().padStart(7, "0");
  return `${group(whole)}.${frac.slice(0, decimals)}`;
}

export function parseRate(value: string): bigint {
  const m = /^(\d{1,6})(?:\.(\d{1,6})\d*)?$/.exec(value);
  if (!m) throw new Error(`Bad rate: ${value}`);
  return BigInt(m[1]!) * RATE_SCALE + BigInt((m[2] ?? "").padEnd(6, "0"));
}

export type Quote = {
  grossCents: bigint;
  feeCents: bigint;
  roundingCents: bigint;
  payoutKes: bigint;
};

/** Gross and payout round down, the fee rounds up. M-Pesa pays whole shillings. */
export function quote(stroops: bigint, rate: bigint): Quote {
  const grossCents = (stroops * rate * 100n) / (STROOPS * RATE_SCALE);
  const feeCents = (grossCents * FEE_BPS + 9_999n) / 10_000n;
  const net = grossCents > feeCents ? grossCents - feeCents : 0n;
  const payoutKes = net / 100n;
  return { grossCents, feeCents, roundingCents: net - payoutKes * 100n, payoutKes };
}

export function payoutLimitError(payoutKes: bigint): string | null {
  if (payoutKes < MIN_PAYOUT_KES) return `M-Pesa pays at least ${MIN_PAYOUT_KES} KES`;
  if (payoutKes > MAX_PAYOUT_KES) return `M-Pesa pays at most ${group(MAX_PAYOUT_KES)} KES at a time`;
  return null;
}

export function formatCents(cents: bigint): string {
  return `${group(cents / 100n)}.${(cents % 100n).toString().padStart(2, "0")}`;
}

export function group(n: bigint): string {
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** At least two decimals, no trailing zeros beyond that. */
export function trimUsdc(stroops: bigint): string {
  return formatUsdc(stroops, 7).replace(/(\.\d\d\d*?)0+$/, "$1");
}
