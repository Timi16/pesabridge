import { createRealtime, rawSql } from "@neon/realtime/server";

type Signal = { id: string; updated_at: Date; status: string; onchain_status: string; payout_status: string; refund_status: string };

/** Only what is needed to notice a change. Details are fetched through the API, which checks the session each time. */
const COLUMNS = "id, updated_at, status, onchain_status, payout_status, refund_status";

/** Live updates for one wallet's withdrawals, or null when Realtime is not configured. */
export async function sealFor(wallet: string, id: string | null) {
  const { NEON_REALTIME_URL: url, NEON_REALTIME_SECRET: secret, DATABASE_URL } = process.env;
  if (!url || !secret || !DATABASE_URL) return { live: null };
  const realtime = createRealtime({ secret, db: new URL(DATABASE_URL).pathname.slice(1) });
  const query = id
    ? rawSql<Signal>(`SELECT ${COLUMNS} FROM withdrawals WHERE wallet = $1 AND id = $2`, [wallet, id])
    : rawSql<Signal>(`SELECT ${COLUMNS} FROM withdrawals WHERE wallet = $1 ORDER BY created_at DESC LIMIT 100`, [wallet]);
  return { live: { url, sealed: await realtime.seal({ query }) } };
}
