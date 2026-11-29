import assert from "node:assert/strict";
import { test } from "node:test";
import { formatCents, formatUsdc, trimUsdc, parseRate, parseUsdc, payoutLimitError, quote } from "./money.ts";

const ok = (s: string) => {
  const p = parseUsdc(s);
  assert.ok(p.ok, s);
  return p.stroops;
};

test("parses valid amounts exactly", () => {
  assert.equal(ok("10"), 100_000_000n);
  assert.equal(ok(" 10.5 "), 105_000_000n);
  assert.equal(ok("1.0000001"), 10_000_001n);
  assert.equal(ok("12."), 120_000_000n);
});

test("rejects bad amounts", () => {
  for (const s of ["", "1,000", "1e3", "-1", "+1", ".5", "abc", "1.00000001", "0", "0.9999999", "NaN", "Infinity", "1 0", "9999999999999"])
    assert.equal(parseUsdc(s).ok, false, s);
});

test("10 USDC at 130.12 pays 1,288 KES", () => {
  const q = quote(ok("10"), parseRate("130.12"));
  assert.equal(formatCents(q.grossCents), "1,301.20");
  assert.equal(formatCents(q.feeCents), "13.02");
  assert.equal(formatCents(q.roundingCents), "0.18");
  assert.equal(q.payoutKes, 1288n);
});

test("every cent is accounted for and never rounds in the user's favour", () => {
  for (let i = 0n; i < 4000n; i++) {
    const s = 10_000_000n + i * 1_234_567n;
    const r = parseRate("129.987654");
    const q = quote(s, r);
    assert.equal(q.grossCents, q.feeCents + q.roundingCents + q.payoutKes * 100n);
    assert.ok(q.feeCents * 10_000n >= q.grossCents * 100n);
    assert.ok(q.roundingCents < 100n);
  }
});

test("survives amounts beyond Number precision", () => {
  const q = quote(ok("999999999999.9999999"), parseRate("130.12"));
  assert.equal(formatCents(q.grossCents), "130,119,999,999,999.99");
});

test("M-Pesa limits", () => {
  assert.match(payoutLimitError(9n)!, /at least 10/);
  assert.equal(payoutLimitError(10n), null);
  assert.equal(payoutLimitError(250_000n), null);
  assert.match(payoutLimitError(250_001n)!, /at most 250,000/);
});

test("rates", () => {
  assert.equal(parseRate("130.12"), 130_120_000n);
  assert.equal(parseRate("129.9876543"), 129_987_654n);
  for (const s of ["", "-1", "1e2", "abc", "1,2"]) assert.throws(() => parseRate(s));
});

test("formats USDC", () => {
  assert.equal(formatUsdc(250_000_000n), "25.00");
  assert.equal(formatUsdc(10_000_001n, 7), "1.0000001");
});

test("trims USDC for display", () => {
  for (const [n, s] of [[100_000_000n, "10.00"], [15_000_000n, "1.50"], [12_345_000n, "1.2345"], [10_000_001n, "1.0000001"], [100_000n, "0.01"]] as const) assert.equal(trimUsdc(n), s);
});
