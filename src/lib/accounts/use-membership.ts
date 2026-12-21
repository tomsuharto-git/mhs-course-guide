"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { getMembership, type Membership } from './family';

/** The signed-in user's family role. Loads once on mount; reload() fetches again. */
export function useMembership(): {
  membership: Membership | null;
  loading: boolean;
  error: boolean;
  reload: () => Promise<void>;
} {
  const [membership, setMembership] = useState<Membership | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const alive = useRef(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const m = await getMembership();
      if (!alive.current) return;
      setMembership(m);
      setError(false);
    } catch {
      if (!alive.current) return;
      setError(true);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  return { membership, loading, error, reload };
}
