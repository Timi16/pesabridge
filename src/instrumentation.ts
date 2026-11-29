/** While the app is in use, sweep on a timer. When idle, the Neon Function's schedule takes over. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.VERCEL || process.env.NO_SWEEP) return;
  const g = globalThis as unknown as { __pbsweep?: NodeJS.Timeout };
  if (g.__pbsweep) return;
  const { sweep } = await import("./server/engine.ts");
  const { assertTestnet } = await import("./server/deps.ts");
  const { recentlyUsed, touch } = await import("./server/activity.ts");
  await assertTestnet().catch((e) => console.error(String(e)));
  touch(); // pick up anything left by a crash
  g.__pbsweep = setInterval(() => {
    if (recentlyUsed()) void sweep().catch((e) => console.error("sweep failed", String(e)));
  }, 15_000);
}
