"use client";

import { useState, useEffect, useCallback } from 'react';
import { decodeShareHash, isShareHash, type SharedPlan } from './share-link';

/**
 * Reads a share link from the URL hash (on mount and on hashchange) and holds it
 * in memory. It never touches localStorage: the visitor decides what to do with it.
 */
// TODO(ui): A share hash that fails to decode is dropped silently; tell the visitor the link looks incomplete.
export function useSharedPlan(): { shared: SharedPlan | null; sharedKey: number; dismiss: () => void } {
  const [shared, setShared] = useState<SharedPlan | null>(null);
  const [sharedKey, setSharedKey] = useState(0);

  useEffect(() => {
    const read = () => {
      const hash = window.location.hash;
      if (!isShareHash(hash)) return; // e.g. #section: not ours
      const decoded = decodeShareHash(hash);
      // A broken share link must not leave an older preview on screen, where it
      // could be saved while the address bar shows a different link.
      setShared(decoded);
      setSharedKey((k) => k + 1);
      history.replaceState(null, '', window.location.pathname + window.location.search);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  const dismiss = useCallback(() => setShared(null), []);

  return { shared, sharedKey, dismiss };
}
