import { api } from "@/server/api";
import { signOut } from "@/server/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const POST = api(async (req) => signOut(req));
