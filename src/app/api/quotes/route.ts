import { api, json } from "@/server/api";
import { requireWallet } from "@/server/auth";
import { createQuote } from "@/server/withdrawals";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const POST = api(async (req) => createQuote(await requireWallet(req), (await json(req)).amount), { max: 30 });
