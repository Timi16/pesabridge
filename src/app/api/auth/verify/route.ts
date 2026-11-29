import { api, json } from "@/server/api";
import { verifyChallenge } from "@/server/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const POST = api(async (req) => verifyChallenge((await json(req)).xdr), { max: 20 });
