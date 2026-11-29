import { api, json } from "@/server/api";
import { createChallenge } from "@/server/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const POST = api(async (req) => createChallenge((await json(req)).address), { max: 20 });
