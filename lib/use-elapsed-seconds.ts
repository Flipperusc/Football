"use client";

import { useEffect, useMemo, useState } from "react";

export function useElapsedSeconds(active: boolean) {
  const session = useMemo(() => ({ active }), [active]);
  const [tick, setTick] = useState<{ session: typeof session; seconds: number }>();

  useEffect(() => {
    if (!session.active) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setTick({ session, seconds: Math.floor((Date.now() - startedAt) / 1_000) });
    }, 1_000);

    return () => window.clearInterval(timer);
  }, [session]);

  return tick?.session === session ? tick.seconds : 0;
}
