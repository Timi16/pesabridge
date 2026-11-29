import { api, json } from "@/server/api";
import { requireWallet } from "@/server/auth";
import { createWithdrawal, listWithdrawals } from "@/server/withdrawals";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const GET = api(async (req) => listWithdrawals(await requireWallet(req), new URL(req.url).searchParams.get("status")));
export const POST = api(async (req) => createWithdrawal(await requireWallet(req), await json(req), req.headers.get("idempotency-key")), { max: 20 });
