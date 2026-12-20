import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { accountsEnabled } from '@/lib/accounts-enabled';

export const metadata: Metadata = {
  title: 'Sign-in problem | MHS Course Guide',
  robots: { index: false },
};

export default function AuthErrorPage() {
  if (!accountsEnabled) notFound();

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 py-20 text-center">
      <h1 className="text-4xl text-mountie-blue font-[family-name:var(--font-heading)] tracking-wide">
        Sign in
      </h1>
      <p className="mt-3 text-text-muted">Sign-in didn&apos;t complete. Try again.</p>
      <Link
        href="/"
        className="inline-block mt-6 px-4 py-2 rounded-lg bg-mountie-blue text-white text-sm font-medium hover:bg-mountie-dark transition-colors"
      >
        Back to the guide
      </Link>
    </div>
  );
}
