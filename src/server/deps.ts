import { horizon, type Horizon } from "./horizon.ts";
import { currentRate, type Rate } from "../lib/rate.ts";
import { PASSPHRASE } from "./env.ts";

/** Seams that tests replace. */
export const deps: { horizon: Horizon; now: () => number; rate: () => Promise<Rate>; fetch: typeof fetch } = {
  horizon,
  now: () => Date.now(),
  rate: currentRate,
  fetch: (...a) => fetch(...a),
};

let networkOk: Promise<void> | null = null;

/** Refuse to work against anything but Stellar Testnet. */
export function assertTestnet(): Promise<void> {
  networkOk ??= deps.horizon
    .root()
    .then((r) => {
      if (r?.network_passphrase !== PASSPHRASE) throw new Error("Horizon is not Stellar Testnet. Refusing to run.");
    })
    .catch((e) => {
      networkOk = null;
      throw e;
    });
  return networkOk;
}
