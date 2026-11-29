import { currentRate } from "@/lib/rate";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json(await currentRate(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "The exchange rate is unavailable right now" }, { status: 503 });
  }
}
