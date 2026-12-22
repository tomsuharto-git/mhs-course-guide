"use client";

import { useState } from 'react';

export type SyncState = 'saved' | 'saving' | 'retrying' | 'failed';

const LABEL: Record<Exclude<SyncState, 'failed'>, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  retrying: 'Not saved — retrying',
};

// Save state of a child's plan. Pure props: no account code, so it's safe anywhere.
export function SyncStatus({
  status,
  error,
  notice = null,
  hasUnsaved,
  onReload,
}: {
  status: SyncState;
  /** The plain reason while status is 'failed'. */
  error: string | null;
  /** A plain note shown beside the status when nothing has failed (say, a refused save that was reloaded). */
  notice?: string | null;
  hasUnsaved: boolean;
  /** Replaces the plan with the server's copy. Rejects if the server can't be reached. */
  onReload: () => Promise<void>;
}) {
  const [reloading, setReloading] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);

  const reload = async () => {
    if (hasUnsaved && !window.confirm("Reloading drops the changes that didn't save. Reload anyway?")) return;
    setReloading(true);
    setReloadFailed(false);
    try {
      await onReload();
    } catch {
      setReloadFailed(true);
    } finally {
      setReloading(false);
    }
  };

  if (status !== 'failed') {
    return (
      <span className="flex flex-wrap items-center gap-2">
        {notice && <span role="alert" className="text-[13px] text-warn">{notice}</span>}
        <span
          role="status"
          className={`text-[13px] font-medium ${status === 'retrying' ? 'text-warn' : 'text-text-muted'}`}
        >
          {LABEL[status]}
        </span>
      </span>
    );
  }

  return (
    <span role="alert" className="flex flex-wrap items-center gap-2 text-[13px] text-red-700">
      <span>{error ?? 'Not saved.'}</span>
      <button
        type="button"
        onClick={reload}
        disabled={reloading}
        className="px-2 py-1 rounded-md border border-red-300 bg-white font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
      >
        Reload
      </button>
      {reloadFailed && <span>Couldn&apos;t reach the server. Try again.</span>}
    </span>
  );
}
