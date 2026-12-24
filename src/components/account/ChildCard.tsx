"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { childErrorMessage, childPhotoUrl, deleteChild, type Child } from "@/lib/accounts/children";
import { setActive } from "@/lib/accounts/active-child";
import { gradeLabel } from "@/lib/school-year";

type Props = {
  child: Child;
  today: Date;
  onEdit: () => void;
  onDeleted: (id: string) => void;
  /** False for a linked student: no Edit and no Delete (the database refuses both anyway). */
  canEdit?: boolean;
};

export function ChildCard({ child, today, onEdit, onDeleted, canEdit = true }: Props) {
  // `resigned`: this URL is already a second signing, so another load failure means
  // the photo really can't be shown and the initial takes its place.
  const [photo, setPhoto] = useState<{ key: string; url: string | null; resigned?: boolean } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  // Re-sign when the photo changes (updated_at moves on every replace). A URL fetched for
  // an older version of the row is ignored.
  const photoKey = child.photo_path ? `${child.photo_path}@${child.updated_at}` : null;
  useEffect(() => {
    if (!photoKey) return;
    let active = true;
    childPhotoUrl(child).then((url) => {
      if (active) setPhoto({ key: photoKey, url });
    });
    return () => {
      active = false;
    };
  }, [child, photoKey]);
  const photoUrl = photoKey && photo?.key === photoKey ? photo.url : null;

  // Signed URLs expire after an hour, so a tab left open shows a broken image. Sign
  // once more on a load error; if that fails too, fall back to the initial.
  const onPhotoError = () => {
    const key = photoKey;
    if (!key || photo?.key !== key) return;
    const retry = !photo.resigned;
    setPhoto({ key, url: null, resigned: true });
    if (!retry) return;
    childPhotoUrl(child).then((url) => {
      setPhoto((current) => (current?.key === key ? { key, url, resigned: true } : current));
    });
  };

  // Focus into the confirm when it opens; back to Delete when it's cancelled.
  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
    else if (wasConfirming.current) deleteRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  const confirmDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      await deleteChild(child.id);
      onDeleted(child.id);
    } catch (err) {
      setError(childErrorMessage(err));
      setDeleting(false);
    }
  };

  const initial = (child.display_name.trim()[0] ?? "?").toUpperCase();

  return (
    <li className="border-t border-border py-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:flex-nowrap">
        <span className="w-14 h-14 shrink-0 rounded-full overflow-hidden border border-border bg-warm-gray flex items-center justify-center">
          {photoUrl ? (
            // Short-lived signed URL from a private bucket; next/image can't cache it usefully.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl} alt="" onError={onPhotoError} className="w-full h-full object-cover" />
          ) : (
            <span aria-hidden className="text-2xl font-[family-name:var(--font-heading)] text-mountie-blue">
              {initial}
            </span>
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-text truncate">{child.display_name}</p>
          <p className="text-[15px] text-text-muted">{gradeLabel(child.class_of, today)}</p>
          <div className="mt-1.5 flex gap-4 whitespace-nowrap text-[15px] font-medium text-mountie-blue">
            {/* Both pages show the active child, so make it this one first. */}
            <Link href="/planner" onClick={() => setActive(child.id)} aria-label={`Plan courses for ${child.display_name}`} className="hover:underline">
              Plan courses
            </Link>
            <Link href="/grades" onClick={() => setActive(child.id)} aria-label={`Grades (optional) for ${child.display_name}`} className="hover:underline">
              Grades (optional)
            </Link>
          </div>
        </div>
        {canEdit && !confirming && (
          <div className="-ml-3 flex w-full shrink-0 gap-1 pl-[72px] sm:ml-0 sm:w-auto sm:pl-0">
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Edit ${child.display_name}`}
              className="px-3 py-1.5 rounded-lg text-[15px] font-medium text-mountie-blue hover:bg-warm-gray"
            >
              Edit
            </button>
            <button
              ref={deleteRef}
              type="button"
              onClick={() => setConfirming(true)}
              aria-label={`Delete ${child.display_name}`}
              className="px-3 py-1.5 rounded-lg text-[15px] font-medium text-text-muted hover:text-red-700 hover:bg-warm-gray"
            >
              Delete
            </button>
          </div>
        )}
      </div>

      {confirming && (
        <div
          role="alertdialog"
          aria-labelledby={confirmId}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !deleting) setConfirming(false);
          }}
          className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4"
        >
          <p id={confirmId} className="text-[15px] text-text">
            Delete {child.display_name}&apos;s profile? This removes their plan, grades and photo. It can&apos;t be undone.
          </p>
          {error && (
            <p role="alert" className="mt-2 text-[15px] text-red-700">
              {error}
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={confirmDelete}
              disabled={deleting}
              className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-[15px] font-medium hover:bg-red-800 disabled:opacity-60"
            >
              {deleting ? "Deleting…" : "Delete profile"}
            </button>
            <button
              ref={cancelRef}
              type="button"
              onClick={() => setConfirming(false)}
              disabled={deleting}
              className="px-3 py-1.5 rounded-lg text-[15px] font-medium text-text hover:bg-white"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
