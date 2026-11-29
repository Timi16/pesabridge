import { defineConfig } from "@neon/config/v1";

const need = (name: string) => ({ value: process.env[name], required: true as const });

export default defineConfig({
  auth: false,
  preview: {
    realtime: { allowedOrigins: [...new Set(["http://localhost:4010", process.env.PUBLIC_URL ?? "http://localhost:4010"])] },
  },
  functions: {
    payouts: {
      name: "Payout results and sweep",
      source: "./src/functions/payouts.ts",
      env: {
        TREASURY_SECRET: need("TREASURY_SECRET"), // Stellar Testnet only
        PAYOUT_PROVIDER: process.env.PAYOUT_PROVIDER ?? "simulator",
        DARAJA_CONSUMER_KEY: need("DARAJA_CONSUMER_KEY"),
        DARAJA_CONSUMER_SECRET: need("DARAJA_CONSUMER_SECRET"),
        DARAJA_INITIATOR_NAME: need("DARAJA_INITIATOR_NAME"),
        DARAJA_INITIATOR_PASSWORD: need("DARAJA_INITIATOR_PASSWORD"),
        DARAJA_SHORTCODE: need("DARAJA_SHORTCODE"),
      },
    },
  },
  triggers: {
    // Every 15 minutes: often enough for a closed tab, rare enough to let the database sleep on the Free plan.
    sweep: { type: "schedule", function: "payouts", cron: "*/15 * * * *", functionPath: "/cron/sweep" },
  },
  branch: (branch) => (branch.isDefault || branch.exists ? {} : { ttl: "7d" }),
});
