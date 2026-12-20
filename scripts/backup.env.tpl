# Env for scripts/backup-supabase.sh. Only op:// references, no secrets.
# Run: op run --env-file=scripts/backup.env.tpl -- scripts/backup-supabase.sh
# Fields live in 1Password, Automation vault, item "env: mhs-course-guide (.env.local)".
SUPABASE_DB_URL="op://Automation/env: mhs-course-guide (.env.local)/SUPABASE_DB_URL"
SUPABASE_URL="op://Automation/env: mhs-course-guide (.env.local)/NEXT_PUBLIC_SUPABASE_URL"
SUPABASE_SERVICE_KEY="op://Automation/env: mhs-course-guide (.env.local)/SUPABASE_SECRET_KEY"
