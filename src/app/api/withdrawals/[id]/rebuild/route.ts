import { api } from "@/server/api";
import { requireWallet } from "@/server/auth";
import { rebuildWithdrawal } from "@/server/withdrawals";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };
export const POST = api<Ctx>(async (req, ctx) => rebuildWithdrawal(await requireWallet(req), (await ctx.params).id), { max: 30 });
