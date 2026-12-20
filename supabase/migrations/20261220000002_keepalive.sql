-- Keep-alive ping for the free plan (a project with no activity for 7 days is paused).
-- anon has no select on any table, so a count on families is refused (42501) before it
-- reaches a row. A function that returns a constant needs no table access and exposes nothing,
-- so it can run as the caller (security invoker) with an empty search_path.
create function public.keepalive()
returns int
language sql
security invoker
set search_path = ''
as $$ select 1 $$;

revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;
