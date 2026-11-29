import { AppError } from "./errors.ts";
import { HorizonDown } from "./horizon.ts";

type Handler<C> = (req: Request, ctx: C) => Promise<unknown>;

const hits = new Map<string, { n: number; reset: number }>();
function limited(key: string, max: number, perMs: number): boolean {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || h.reset < now) {
    if (hits.size > 5000) hits.clear();
    hits.set(key, { n: 1, reset: now + perMs });
    return false;
  }
  return ++h.n > max;
}

export function api<C = unknown>(fn: Handler<C>, opts: { max?: number } = {}) {
  return async (req: Request, ctx: C): Promise<Response> => {
    const headers = { "Cache-Control": "no-store" };
    try {
      const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
      if (limited(`${ip}|${new URL(req.url).pathname}`, opts.max ?? 120, 60_000)) throw new AppError(429, "slow_down", "Too many requests. Wait a moment.");
      const out = await fn(req, ctx);
      return out instanceof Response ? out : Response.json(out ?? { ok: true }, { headers });
    } catch (e) {
      if (e instanceof AppError) return Response.json({ error: e.message, code: e.code }, { status: e.status, headers });
      if (e instanceof HorizonDown) return Response.json({ error: "Stellar Testnet is not responding. Try again shortly.", code: "stellar_down" }, { status: 503, headers });
      console.error(e);
      return Response.json({ error: "Something went wrong on our side. Try again.", code: "internal" }, { status: 500, headers });
    }
  };
}

export async function json(req: Request): Promise<Record<string, unknown>> {
  const raw = await req.text();
  if (raw.length > 50_000) throw new AppError(413, "too_big", "That request is too large.");
  try {
    const v = JSON.parse(raw || "{}");
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {
    /* below */
  }
  throw new AppError(400, "bad_json", "The request could not be read.");
}
