import { api } from "@/server/api";
import { requireWallet } from "@/server/auth";
import { cancelWithdrawal } from "@/server/withdrawals";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };
export const POST = api<Ctx>(async (req, ctx) => cancelWithdrawal(await requireWallet(req), (await ctx.params).id), { max: 30 });
