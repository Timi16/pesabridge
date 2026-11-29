import { daraja } from "./daraja.ts";
import { simulator } from "./simulator.ts";
import type { PayoutProvider } from "./types.ts";

export function provider(id: string): PayoutProvider {
  if (id === "daraja") return daraja;
  if (id === "simulator") return simulator;
  throw new Error(`Unknown provider ${id}`);
}
