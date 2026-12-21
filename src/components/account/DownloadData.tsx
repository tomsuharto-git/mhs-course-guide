"use client";

import { useState } from "react";
import { downloadMyData, DOWNLOAD_ERROR } from "@/lib/accounts/export";

// A self-contained "Download my data" button. Task 4's delete confirmation reuses it.
export function DownloadData({ onDownloaded }: { onDownloaded?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await downloadMyData();
      onDownloaded?.();
    } catch {
      setError(DOWNLOAD_ERROR);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={run}
        disabled={busy}
        aria-busy={busy}
        className="px-3 py-1.5 rounded-lg border border-border text-sm font-medium text-text hover:bg-warm-gray disabled:opacity-60"
      >
        {busy ? "Preparing…" : "Download my data"}
      </button>
      <p className="mt-2 text-sm text-text-muted">Plans, grades and GPA as a text file. Photos aren&apos;t included.</p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
