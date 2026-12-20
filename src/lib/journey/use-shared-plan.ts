"use client";

import { useState, useEffect, useCallback } from 'react';
import { decodeShareHash, type SharedPlan } from './share-link';

/**
 * Reads a share link from the URL hash (on mount and on hashchange) and holds it
 * in memory. It never touches localStorage: the visitor decides what to do with it.
 */
export function useSharedPlan(): { shared: SharedPlan | null; dismiss: () => void } {
  const [shared, setShared] = useState<SharedPlan | null>(null);

  useEffect(() => {
    const read = () => {
      const hash = window.location.hash;
      if (!hash) return;
      const decoded = decodeShareHash(hash);
      if (decoded) {
        setShared(decoded);
        history.replaceState(null, '', window.location.pathname);
      }
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  const dismiss = useCallback(() => setShared(null), []);

  return { shared, dismiss };
}
