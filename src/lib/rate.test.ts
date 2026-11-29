import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchRate } from "./rate.ts";

const fake = (gecko: unknown, er: unknown) =>
  (async (url: string) => {
    const v = url.includes("coingecko") ? gecko : er;
    if (v instanceof Error) throw v;
    const body = url.includes("coingecko") ? { "usd-coin": { kes: v } } : { rates: { KES: v } };
    return { ok: true, json: async () => body };
  }) as unknown as typeof fetch;

test("uses the primary source", async () => assert.equal((await fetchRate(fake(130.12, 129.5))).rate, "130.1200"));
test("falls back when the primary is down", async () => assert.equal((await fetchRate(fake(new Error("down"), 129.5))).source, "ExchangeRate-API"));
test("ignores an absurd primary", async () => assert.equal((await fetchRate(fake(1.3, 129.5))).rate, "129.5000"));
test("refuses when sources disagree", async () => assert.rejects(fetchRate(fake(130, 160)), /disagree/));
test("refuses when nothing is usable", async () => assert.rejects(fetchRate(fake(new Error("x"), null)), /No rate source/));
