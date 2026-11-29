/** Neon Function: receives payout results at a public address, and sweeps on a schedule. */
import { parseTriggerDelivery } from "@neon/functions/triggers";
import { assertTestnet } from "../server/deps.ts";
import { handleCallback, sweep } from "../server/engine.ts";

const CALLBACK = /^\/api\/webhooks\/payout\/(simulator|daraja)\/([A-Za-z0-9_-]{10,64})\/(result|timeout)$/;

export default {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname === "/health") return Response.json({ ok: true });
    if (req.method !== "POST") return Response.json({ error: "Not found" }, { status: 404 });

    if (url.pathname === "/cron/sweep") {
      const t = await parseTriggerDelivery(req); // only Neon's own scheduler can send this header
      if (!t.ok) return Response.json({ error: t.error }, { status: t.error === "invalid_body" ? 400 : 401 });
      await assertTestnet();
      // Keep going for about a minute while something is moving, so one run can finish a payment.
      let done = await sweep();
      for (let i = 0; i < 7 && done.moving > 0; i++) {
        await new Promise((r) => setTimeout(r, 8_000));
        done = await sweep();
      }
      console.log("scheduled sweep", t.invocation.invocationId, JSON.stringify(done));
      return Response.json(done);
    }

    const m = CALLBACK.exec(url.pathname);
    if (!m) return Response.json({ error: "Not found" }, { status: 404 });
    const raw = await req.text();
    if (raw.length > 100_000) return Response.json({ error: "Too large" }, { status: 413 });
    try {
      const r = await handleCallback(m[1]!, m[2]!, m[3]!, raw);
      return Response.json({ ResultCode: r.status === 200 ? 0 : 1, ResultDesc: r.status === 200 ? "Accepted" : "Rejected" }, { status: r.status });
    } catch (e) {
      console.error("callback failed", e);
      return Response.json({ ResultCode: 1, ResultDesc: "Try again" }, { status: 500 });
    }
  },
};
