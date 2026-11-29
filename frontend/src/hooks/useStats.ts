import { useCallback, useEffect, useState } from "react";
import { devmindApi } from "@/api/endpoints";
import type { Stats } from "@/api/types";

const REFRESH_MS = 15_000;

/** Workspace stats, refreshed every 15 s; `offline` turns true while the API is unreachable. */
export function useStats() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [offline, setOffline] = useState(false);

  const reload = useCallback(() => {
    devmindApi
      .stats()
      .then((s) => {
        setStats(s);
        setOffline(false);
      })
      .catch(() => setOffline(true));
  }, []);

  useEffect(() => {
    reload();
    const timer = setInterval(reload, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);

  return { stats, offline, reload };
}
