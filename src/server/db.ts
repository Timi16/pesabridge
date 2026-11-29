import { mkdirSync } from "node:fs";
import { SCHEMA } from "./schema.ts";

export type Row = Record<string, any>;
export type Query = (sql: string, params?: unknown[]) => Promise<Row[]>;
export type Db = { query: Query; tx<T>(fn: (q: Query) => Promise<T>): Promise<T> };

/** Neon's URLs say sslmode=require; verify-full keeps the certificate checks and silences pg's warning. */
const strict = (url: string) => url.replace("sslmode=require", "sslmode=verify-full");

/** Applies the schema. Use a direct (unpooled) connection. */
export async function migrate(url: string): Promise<void> {
  const { default: pg } = await import("pg");
  const c = new pg.Client({ connectionString: strict(url) });
  await c.connect();
  try {
    await c.query("SELECT pg_advisory_lock(7263001)");
    await c.query(SCHEMA);
  } finally {
    await c.end();
  }
}

const DROPPED = /ECONNRESET|ECONNREFUSED|EPIPE|ETIMEDOUT|Connection terminated|Authentication timed out|timeout exceeded when trying to connect/i;

/** Tries again when the connection drops. Only for work that is safe to repeat. */
export async function retryDropped<T>(fn: () => Promise<T>, waits = [150, 600]): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const text = `${(e as any)?.code ?? ""} ${(e as Error)?.message ?? e}`;
      if (i >= waits.length || !DROPPED.test(text)) throw e;
      await new Promise((r) => setTimeout(r, waits[i]));
    }
  }
}
const isRead = (sql: string) => /^\s*SELECT\b/i.test(sql) && !/\bFOR\s+UPDATE\b/i.test(sql);

export async function postgres(url: string): Promise<Db> {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: strict(url), max: 5, keepAlive: true, connectionTimeoutMillis: 10_000 });
  pool.on("error", (e) => console.error("database connection dropped:", e.message)); // scale to zero closes idle connections
  return {
    // A write may have been applied before the connection dropped, so only reads are repeated.
    query: async (sql, params = []) => (await (isRead(sql) ? retryDropped(() => pool.query(sql, params)) : pool.query(sql, params))).rows,
    tx: async (fn) => {
      // Nothing has happened until BEGIN succeeds, so getting that far can be repeated.
      const c = await retryDropped(async () => {
        const k = await pool.connect();
        try {
          await k.query("BEGIN");
          return k;
        } catch (e) {
          k.release(true);
          throw e;
        }
      });
      let broken = false;
      try {
        const out = await fn(async (sql, params = []) => (await c.query(sql, params)).rows);
        await c.query("COMMIT");
        return out;
      } catch (e) {
        await c.query("ROLLBACK").catch(() => (broken = true));
        throw e;
      } finally {
        c.release(broken);
      }
    },
  };
}

/** Embedded Postgres, for local work and tests. */
export async function embedded(dir?: string): Promise<Db> {
  const name = "@electric-sql/pglite"; // not a literal, so the Neon Function bundle leaves it out
  const { PGlite } = (await import(/* turbopackIgnore: true */ /* webpackIgnore: true */ name)) as typeof import("@electric-sql/pglite");
  if (dir) mkdirSync(dir, { recursive: true });
  const lite = await PGlite.create(dir);
  await lite.exec(SCHEMA);
  return {
    query: async (sql, params = []) => (await lite.query(sql, params as any[])).rows as Row[],
    tx: (fn) => lite.transaction((t) => fn(async (sql, params = []) => (await t.query(sql, params as any[])).rows as Row[])) as Promise<any>,
  };
}

const g = globalThis as unknown as { __pbdb?: Promise<Db> };

export function db(): Promise<Db> {
  if (!g.__pbdb) {
    const url = process.env.DATABASE_URL;
    if (!url && (process.env.VERCEL || process.env.NEON_BRANCH_ID)) throw new Error("DATABASE_URL is required when deployed");
    g.__pbdb = url ? postgres(url) : embedded("data/pg");
    g.__pbdb.catch(() => (g.__pbdb = undefined));
  }
  return g.__pbdb;
}

export function setDbForTests(d: Db) {
  g.__pbdb = Promise.resolve(d);
}
