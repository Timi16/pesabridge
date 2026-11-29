import { api, json } from "@/server/api";
import { requireWallet } from "@/server/auth";
import { submitTestUsdc } from "@/server/testnet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const POST = api(async (req) => submitTestUsdc(await requireWallet(req), (await json(req)).xdr), { max: 10 });
