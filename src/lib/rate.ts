import { parseRate } from "./money.ts";

export type Rate = { rate: string; source: string; fetchedAt: string };

const MIN = 80;
const MAX = 250;
const MAX_DISAGREEMENT = 0.05;
const FRESH_MS = 60_000;
/** A cached rate may stand in for an outage this long, then quoting stops. */
const STALE_MS = 10 * 60_000;

type Source = { name: string; get: (f: typeof fetch) => Promise<number> };

const SOURCES: Source[] = [
  {
    name: "CoinGecko",
    get: async (f) => {
      const r = await f("https://api.coingecko.com/api/v3/simple/price?ids=usd-coin&vs_currencies=kes", { signal: AbortSignal.timeout(6000) });
      if (!r.ok) throw new Error(`CoinGecko ${r.status}`);
      return ((await r.json()) as { "usd-coin": { kes: number } })["usd-coin"].kes;
    },
  },
  {
    name: "ExchangeRate-API",
    get: async (f) => {
      const r = await f("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(6000) });
      if (!r.ok) throw new Error(`ExchangeRate-API ${r.status}`);
      return ((await r.json()) as { rates: { KES: number } }).rates.KES;
    },
  },
];

const sane = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= MIN && n <= MAX;

/** Uses the first sane source; refuses if two sane sources disagree too much. */
export async function fetchRate(f: typeof fetch = fetch, now = Date.now()): Promise<Rate> {
  const results = await Promise.allSettled(SOURCES.map((s) => s.get(f)));
  const good = results.flatMap((r, i) => (r.status === "fulfilled" && sane(r.value) ? [{ name: SOURCES[i]!.name, value: r.value }] : []));
  const first = good[0];
  if (!first) throw new Error("No rate source is available");
  const second = good[1];
  if (second && Math.abs(first.value - second.value) / first.value > MAX_DISAGREEMENT) throw new Error("Rate sources disagree");
  const rate = first.value.toFixed(4);
  parseRate(rate);
  return { rate, source: first.name, fetchedAt: new Date(now).toISOString() };
}

let cache: { value: Rate; at: number } | null = null;
let inflight: Promise<Rate> | null = null;

export async function currentRate(): Promise<Rate> {
  const now = Date.now();
  if (cache && now - cache.at < FRESH_MS) return cache.value;
  inflight ??= fetchRate()
    .then((value) => {
      cache = { value, at: Date.now() };
      return value;
    })
    .finally(() => {
      inflight = null;
    });
  try {
    return await inflight;
  } catch (e) {
    if (cache && now - cache.at < STALE_MS) return cache.value;
    throw e;
  }
}
