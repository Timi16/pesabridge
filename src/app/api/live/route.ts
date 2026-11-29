import { api, json } from "@/server/api";
import { requireWallet } from "@/server/auth";
import { sealFor } from "@/server/realtime";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const POST = api(async (req) => {
  const wallet = await requireWallet(req);
  const { id } = await json(req);
  return sealFor(wallet, typeof id === "string" && /^[0-9a-f-]{36}$/.test(id) ? id : null);
});
