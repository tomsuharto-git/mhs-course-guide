// Accounts are off unless this is exactly "true". Inlined at build time, so when it's
// unset (production, until the privacy policy is rewritten) no sign-in code runs.
export const accountsEnabled = process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED === 'true';
