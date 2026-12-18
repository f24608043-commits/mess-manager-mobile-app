import { useEffect, useState, useCallback } from 'react';
import { onDbChange } from './db';

/** Run an async SQLite query; re-runs whenever local data changes. */
export function useQuery<T>(fn: () => Promise<T>, deps: any[] = []): { data: T | null; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick(t => t + 1), []);

  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetching requires a loading flag
    setLoading(true);
    fn().then(r => { if (alive) { setData(r); setLoading(false); } })
      .catch(e => { console.warn('useQuery failed:', e?.message ?? e); if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  useEffect(() => {
    return onDbChange(reload);
  }, [reload]);

  return { data, loading, reload };
}
