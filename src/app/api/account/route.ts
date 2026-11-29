import { api } from "@/server/api";
import { requireWallet } from "@/server/auth";
import { accountFor } from "@/server/testnet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const GET = api(async (req) => accountFor(await requireWallet(req)));
