import { api } from "@/server/api";
import { assertTestnet } from "@/server/deps";
import { env } from "@/server/env";
import { lastSweep } from "@/server/engine";
import { provider } from "@/server/providers";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const GET = api(async () => {
  await assertTestnet();
  const at = await lastSweep();
  return { network: "Stellar Testnet", provider: provider(env().provider).label, simulated: env().provider === "simulator", treasury: env().treasury.publicKey(), lastSweep: at ? new Date(at).toISOString() : null };
});
