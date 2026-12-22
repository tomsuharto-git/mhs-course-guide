"use client";

import { useState } from "react";

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
}

export function SearchBar({ value, onChange }: SearchBarProps) {
  // `value` comes back through the URL, a beat behind fast typing. The box shows what was
  // typed, and follows the URL only when the visitor isn't in it (Back, Clear all filters).
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  const [focused, setFocused] = useState(false);
  if (value !== seen) {
    setSeen(value);
    if (!focused) setDraft(value);
  }
  const change = (next: string) => {
    setDraft(next);
    onChange(next);
  };

  return (
    <div className="relative">
      <svg
        className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.35-4.35" />
      </svg>
      <input
        type="text"
        value={draft}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => change(e.target.value)}
        aria-label="Search courses"
        placeholder="Name, code or keyword"
        className="w-full pl-11 pr-10 py-3 border border-border rounded-lg bg-white text-base placeholder:text-text-muted focus:border-mountie-blue focus:outline-none focus:ring-1 focus:ring-mountie-blue"
      />
      {draft && (
        <button
          onClick={() => change("")}
          aria-label="Clear search"
          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-md text-text-muted hover:text-text hover:bg-warm-gray transition-colors"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      )}
    </div>
  );
}
