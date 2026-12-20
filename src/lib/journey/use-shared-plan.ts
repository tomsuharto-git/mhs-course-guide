"use client";

import { useState, useEffect, useCallback } from 'react';
import { decodeShareHash, isShareHash, type SharedPlan } from './share-link';

// The share hash behind the preview on screen right now, if any. The hook strips the
// hash from the address bar, so sign-in reads it from here to bring the visitor back
// to the same preview. Memory only: it is never written to storage.
let openShareHash: string | null = null;

/** The share hash (e.g. "#p=…") of the shared plan being previewed, or null. */
export function currentShareHash(): string | null {
  return openShareHash;
}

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
      openShareHash = decoded ? hash : null;
      history.replaceState(null, '', window.location.pathname + window.location.search);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => {
      window.removeEventListener('hashchange', read);
      openShareHash = null;
    };
  }, []);

  const dismiss = useCallback(() => {
    openShareHash = null;
    setShared(null);
  }, []);

  return { shared, sharedKey, dismiss };
}
