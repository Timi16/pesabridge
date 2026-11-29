import { api } from "@/server/api";
import { handleCallback } from "@/server/engine";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ provider: string; token: string; kind: string }> };
export const POST = api<Ctx>(async (req, ctx) => {
  const p = await ctx.params;
  if (!["simulator", "daraja"].includes(p.provider) || !["result", "timeout"].includes(p.kind)) return Response.json({ error: "Not found" }, { status: 404 });
  const raw = await req.text();
  if (raw.length > 100_000) return Response.json({ error: "Too large" }, { status: 413 });
  const r = await handleCallback(p.provider, p.token, p.kind, raw);
  return Response.json({ ResultCode: r.status === 200 ? 0 : 1, ResultDesc: r.status === 200 ? "Accepted" : "Rejected" }, { status: r.status });
}, { max: 600 });
