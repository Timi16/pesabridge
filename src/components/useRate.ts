"use client";
import { useEffect, useState } from "react";

export type LiveRate = { rate: string; source: string; fetchedAt: string };

/** The live rate, refreshed every minute while the page is visible. null = loading, false = unavailable. */
export function useRate(): LiveRate | null | false {
  const [rate, set] = useState<LiveRate | null | false>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch("/api/rate");
        if (!r.ok) throw 0;
        const v = await r.json();
        if (alive) set(v);
      } catch {
        if (alive) set(false);
      }
    };
    load();
    const t = setInterval(load, 60_000);
    document.addEventListener("visibilitychange", load);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);
  return rate;
}
