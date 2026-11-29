"use client";
import { useEffect, useRef, useState } from "react";
import { useWallet } from "./Wallet";

/**
 * Calls onChange when this wallet's withdrawals change in the database. Returns true while live.
 * If Realtime is off or drops, it returns false and the caller keeps polling.
 */
export function useLive(id: string | null, onChange: () => void): boolean {
  const { session, call } = useWallet();
  const [live, setLive] = useState(false);
  const cb = useRef(onChange);
  cb.current = onChange;
  const wallet = session?.wallet;

  useEffect(() => {
    if (!wallet) return;
    let stop = false;
    let retry: ReturnType<typeof setTimeout>;
    let renew: ReturnType<typeof setTimeout>;
    let close = () => {};
    let tries = 0;

    const start = async () => {
      try {
        const [{ createRealtimeClient }, first] = await Promise.all([import("@neon/realtime/client"), call("/api/live", { body: { id } })]);
        if (stop || !first.live) return;
        const client = createRealtimeClient({ url: first.live.url });
        const sub = client.subscribe(first.live.sealed);
        close = () => {
          sub.unsubscribe();
          client.close();
        };
        const schedule = (expiresAt: string | number | Date) => {
          clearTimeout(renew);
          renew = setTimeout(async () => {
            try {
              const next = await call("/api/live", { body: { id } });
              if (stop || !next.live) return;
              await sub.renew(next.live.sealed);
              schedule(next.live.sealed.expiresAt);
            } catch {
              again();
            }
          }, Math.max(1000, new Date(expiresAt).getTime() - Date.now() - 10_000));
        };
        const again = () => {
          if (stop) return;
          setLive(false);
          close();
          clearTimeout(renew);
          clearTimeout(retry);
          retry = setTimeout(start, Math.min(60_000, 2000 * 2 ** tries++));
        };
        schedule((first.live.sealed as any).expiresAt);
        // "changes" for single rows, "rows" (the whole result again) for ordered lists. Either means something moved.
        sub.onUpdate(() => cb.current());
        sub.onStateChange((s: { status: string }) => {
          if (stop) return;
          if (s.status === "live") {
            tries = 0;
            setLive(true);
          } else if (s.status === "error") again();
          else if (s.status !== "stale") setLive(false);
        });
      } catch {
        if (!stop) retry = setTimeout(start, Math.min(60_000, 2000 * 2 ** tries++));
      }
    };
    start();
    return () => {
      stop = true;
      clearTimeout(retry);
      clearTimeout(renew);
      close();
      setLive(false);
    };
  }, [wallet, id, call]);

  return live;
}
