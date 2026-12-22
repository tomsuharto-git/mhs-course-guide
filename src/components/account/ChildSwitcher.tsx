"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useActiveChild } from "@/lib/accounts/active-child";
import { childPhotoUrl, type Child } from "@/lib/accounts/children";
import { gradeLabel } from "@/lib/school-year";

type Variant = "desktop" | "mobile";

// Header control for the child being planned for. Only rendered signed in (inside AccountMenu,
// which is loaded behind the accounts flag). Renders nothing until there is a child.
export function ChildSwitcher({
  variant = "desktop",
  onPicked,
  student = false,
}: {
  variant?: Variant;
  onPicked?: () => void;
  /** A linked student: the /account link is their profile, not a family to manage. */
  student?: boolean;
}) {
  const { children, active, setActive, refresh } = useActiveChild();
  const [today] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!children || children.length === 0 || !active) return null;

  const pick = (id: string) => {
    setActive(id);
    setOpen(false);
    onPicked?.();
  };

  const list = (
    <ul className="space-y-0.5">
      {children.map((c) => (
        <li key={c.id}>
          <button
            type="button"
            onClick={() => pick(c.id)}
            aria-current={c.id === active.id ? "true" : undefined}
            className={`w-full flex items-center gap-2.5 px-2 py-2 rounded-lg text-left hover:bg-warm-gray ${
              c.id === active.id ? "bg-warm-gray" : ""
            }`}
          >
            <ChildAvatar child={c} />
            <span className="min-w-0">
              <span className="block text-[15px] font-medium text-text truncate">{c.display_name}</span>
              <span className="block text-[13px] text-text-muted truncate">{gradeLabel(c.class_of, today)}</span>
            </span>
          </button>
        </li>
      ))}
      <li>
        <Link
          href="/account"
          onClick={() => {
            setOpen(false);
            onPicked?.();
          }}
          className="block px-2 py-2 rounded-lg text-[15px] font-medium text-mountie-blue hover:bg-warm-gray"
        >
          {student ? "Your profile" : "Manage family"}
        </Link>
      </li>
    </ul>
  );

  if (variant === "mobile") {
    return (
      <div className="pt-1">
        <p className="px-3 pt-1 pb-1 text-[13px] font-medium text-text-muted">Planning for</p>
        {list}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative ml-2">
      <button
        type="button"
        onClick={() => {
          if (!open) void refresh();
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        aria-label={`Planning for ${active.display_name}. Switch child`}
        className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-full border border-border hover:bg-warm-gray transition-colors"
      >
        <ChildAvatar child={active} size="sm" />
        <span className="text-left leading-tight">
          <span className="block text-[15px] font-medium text-text max-w-[11rem] truncate">{active.display_name}</span>
          <span className="block text-[13px] text-text-muted max-w-[11rem] truncate">
            {gradeLabel(active.class_of, today)}
          </span>
        </span>
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 w-64 rounded-lg border border-border bg-white shadow-lg p-2 z-50">
          {list}
        </div>
      )}
    </div>
  );
}

/** The child's photo (a signed URL), or their initial. */
export function ChildAvatar({ child, size = "md" }: { child: Child; size?: "sm" | "md" }) {
  const photoKey = child.photo_path ? `${child.photo_path}@${child.updated_at}` : null;
  const [photo, setPhoto] = useState<{ key: string; url: string | null } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!photoKey) return;
    let live = true;
    childPhotoUrl(child).then((url) => {
      if (live) setPhoto({ key: photoKey, url });
    });
    return () => {
      live = false;
    };
  }, [child, photoKey]);

  const url = photoKey && photo?.key === photoKey && failedKey !== photoKey ? photo.url : null;
  const box = size === "sm" ? "w-7 h-7 text-[13px]" : "w-8 h-8 text-[15px]";
  if (url) {
    return (
      // Signed storage URLs aren't in next.config images; a plain img keeps this self-contained.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt=""
        onError={() => setFailedKey(photoKey)}
        className={`${box} rounded-full object-cover border border-border shrink-0`}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={`${box} rounded-full bg-mountie-blue text-white font-medium flex items-center justify-center shrink-0`}
    >
      {(child.display_name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}
