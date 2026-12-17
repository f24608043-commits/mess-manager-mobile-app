import { useEffect, useState, useCallback } from 'react';
import { onDbChange } from './db';
import { onSyncEvent } from './sync';

/** Run an async SQLite query; re-runs whenever local data changes or a sync finishes. */
export function useQuery<T>(fn: () => Promise<T>, deps: any[] = []): { data: T | null; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick(t => t + 1), []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fn().then(r => { if (alive) { setData(r); setLoading(false); } })
      .catch(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  useEffect(() => {
    const u1 = onDbChange(reload);
    const u2 = onSyncEvent(reload);
    return () => { u1(); u2(); };
  }, [reload]);

  return { data, loading, reload };
}
