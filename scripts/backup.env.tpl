# Env for scripts/backup-supabase.sh. Only op:// references, no secrets.
# Run: op run --env-file=scripts/backup.env.tpl -- scripts/backup-supabase.sh
# Fields live in 1Password, Automation vault, item "env: mhs-course-guide (.env.local)". The refs use
# the item ID because op rejects the ":" in that title inside a secret reference.
SUPABASE_DB_URL="op://Automation/nlc56ohokm3rnejac4azcl7x34/SUPABASE_DB_URL"
SUPABASE_URL="op://Automation/nlc56ohokm3rnejac4azcl7x34/NEXT_PUBLIC_SUPABASE_URL"
SUPABASE_SERVICE_KEY="op://Automation/nlc56ohokm3rnejac4azcl7x34/SUPABASE_SECRET_KEY"
