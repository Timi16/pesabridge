import { api } from "@/server/api";
import { requireWallet } from "@/server/auth";
import { prepareTestUsdc } from "@/server/testnet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const POST = api(async (req) => prepareTestUsdc(await requireWallet(req)), { max: 10 });
