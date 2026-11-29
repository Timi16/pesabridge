import { api, json } from "@/server/api";
import { requireWallet } from "@/server/auth";
import { submitWithdrawal } from "@/server/withdrawals";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };
export const POST = api<Ctx>(async (req, ctx) => submitWithdrawal(await requireWallet(req), (await ctx.params).id, (await json(req)).xdr), { max: 30 });
