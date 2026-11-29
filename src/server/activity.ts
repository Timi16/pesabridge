const g = globalThis as unknown as { __pbactive?: number };
export const touch = () => void (g.__pbactive = Date.now());
/** True if a withdrawal was used in the last five minutes, so an idle app lets the database sleep. */
export const recentlyUsed = () => Date.now() - (g.__pbactive ?? 0) < 5 * 60_000;
