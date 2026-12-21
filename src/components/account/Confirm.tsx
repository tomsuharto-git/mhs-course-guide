"use client";

import { useEffect, useRef } from "react";

/** An inline confirm in the style of ChildCard's delete confirm. */
export function Confirm({
  id,
  text,
  action,
  busyAction,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  id: string;
  text: string;
  action: string;
  busyAction: string;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);
  return (
    <div
      role="alertdialog"
      aria-labelledby={id}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) onCancel();
      }}
      className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4"
    >
      <p id={id} className="text-sm text-text">
        {text}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-sm font-medium hover:bg-red-800 disabled:opacity-60"
        >
          {busy ? busyAction : action}
        </button>
        <button
          ref={cancelRef}
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="px-3 py-1.5 rounded-lg text-sm font-medium text-text hover:bg-white"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
