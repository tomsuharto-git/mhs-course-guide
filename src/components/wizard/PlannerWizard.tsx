"use client";

import dynamic from 'next/dynamic';
import { DevicePlanner, PlannerSpinner } from './PlannerCore';

// The flag is read right here, not through accountsEnabled, so the bundler sees a constant
// `false` when it's unset and drops the import: the signed-out planner then ships no
// Supabase code. The signed-in path (active child, child plan sync) lives in AccountPlanner.
const AccountPlanner =
  process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED === 'true'
    ? dynamic(() => import('./AccountPlanner'), { ssr: false, loading: () => <PlannerSpinner /> })
    : null;

export function PlannerWizard() {
  if (AccountPlanner) return <AccountPlanner />;
  return <DevicePlanner />;
}
