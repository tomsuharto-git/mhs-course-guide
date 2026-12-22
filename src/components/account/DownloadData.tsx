"use client";

import { useRef, useState } from "react";
import { downloadMyData, DOWNLOAD_ERROR } from "@/lib/accounts/export";

// A self-contained "Download my data" button. Task 4's delete confirmation reuses it.
export function DownloadData({ onDownloaded }: { onDownloaded?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // State updates land after a render, so two quick clicks would both see busy false.
  const running = useRef(false);

  const run = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    let ok = false;
    try {
      await downloadMyData();
      ok = true;
    } catch {
      setError(DOWNLOAD_ERROR);
    } finally {
      running.current = false;
      setBusy(false);
    }
    // Apart from the download's try: a callback that throws is the caller's bug, not a failed
    // download. Logged, not shown.
    if (!ok) return;
    try {
      onDownloaded?.();
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={run}
        disabled={busy}
        aria-busy={busy}
        className="px-3 py-1.5 rounded-lg border border-border text-[15px] font-medium text-text hover:bg-warm-gray disabled:opacity-60"
      >
        {busy ? "Preparing…" : "Download my data"}
      </button>
      <p className="mt-2 text-[15px] text-text-muted">Plans, grades and GPA as a text file. Photos aren&apos;t included.</p>
      {error && (
        <p role="alert" className="mt-2 text-[15px] text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
