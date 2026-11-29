import { api } from "@/server/api";
import { cronSecret } from "@/server/env";
import { AppError } from "@/server/errors";
import { safeEqual } from "@/server/refs";
import { sweep } from "@/server/engine";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const run = api(async (req) => {
  const given = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
  if (!safeEqual(given, cronSecret())) throw new AppError(401, "unauthorised", "Not allowed.");
  return sweep();
});
export const GET = run;
export const POST = run;
