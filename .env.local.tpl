# 1Password: env: mhs-course-guide (.env.local)
ANTHROPIC_API_KEY=op://Automation/nlc56ohokm3rnejac4azcl7x34/ANTHROPIC_API_KEY

# Accounts (Plan 2). Off unless exactly "true"; production leaves it unset.
# Local dev: export them in your shell from the local Supabase stack (see CLAUDE.md,
# "Accounts, locally"). They stay commented out here so this file can't override the
# exported values. The cloud URL and key live in Vercel (Preview, and Production for
# the keep-alive only), not here: local dev always talks to the local stack.
# NEXT_PUBLIC_ACCOUNTS_ENABLED=
# NEXT_PUBLIC_SUPABASE_URL=
# NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
