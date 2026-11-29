import { api } from "@/server/api";
import { requireWallet } from "@/server/auth";
import { getWithdrawal } from "@/server/withdrawals";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };
export const GET = api<Ctx>(async (req, ctx) => getWithdrawal(await requireWallet(req), (await ctx.params).id));
