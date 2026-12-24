"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { AccountButton } from "@/components/account/AccountButton";

const NAV_ITEMS = [
  { href: "/tracks", label: "Tracks" },
  { href: "/courses", label: "Courses" },
  { href: "/planner", label: "Planner" },
  { href: "/programs", label: "Programs" },
  { href: "/requirements", label: "Requirements" },
  { href: "/details", label: "Details" },
  { href: "/source", label: "Source" },
];

export function Header() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-white print:hidden">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between h-14">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <span className="font-[family-name:var(--font-heading)] text-2xl leading-none text-text">
              MHS
            </span>
            <span className="ml-2 hidden text-sm text-text-muted sm:inline">
              The Unofficial Course Guide
            </span>
          </Link>

          {/* Desktop nav: from 1100px, where the links, the child switcher and the account button all fit */}
          <nav className="hidden min-[1100px]:flex items-center">
            {NAV_ITEMS.map((item) => {
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`px-3 py-2 text-[15px] last:-mr-3 ${active ? "font-semibold text-text" : "text-text-muted hover:text-text"}`}
                >
                  {item.label}
                </Link>
              );
            })}
            <AccountButton />
          </nav>

          {/* Mobile hamburger */}
          <button
            className="min-[1100px]:hidden p-2 -mr-2 text-text-muted"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Toggle menu"
            aria-expanded={menuOpen}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
              {menuOpen ? (
                <path d="M4 4l12 12M4 16L16 4" />
              ) : (
                <path d="M3 5h14M3 10h14M3 15h14" />
              )}
            </svg>
          </button>
        </div>

        {/* Mobile menu */}
        {menuOpen && (
          // Any link in here closes the menu, the account ones included, even to the page already open.
          <nav
            className="min-[1100px]:hidden pb-3 pt-1 space-y-0.5"
            onClick={(e) => {
              if (!(e.target as Element).closest("a")) return;
              setMenuOpen(false);
              // Once the menu has gone: a link to the open page doesn't navigate, so it wouldn't scroll.
              requestAnimationFrame(() => window.scrollTo(0, 0));
            }}
          >
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`block py-2.5 text-base ${pathname.startsWith(item.href) ? "font-semibold text-text" : "text-text-muted"}`}
              >
                {item.label}
              </Link>
            ))}
            <AccountButton variant="mobile" />
          </nav>
        )}
      </div>
    </header>
  );
}
