-- Who agreed to the Terms and Privacy Policy, to which version, and when. Asked once after the
-- first sign-in, and again when the app's TERMS_VERSION goes up (src/components/legal/dates.ts).
-- One row per person per version, never changed. Goes with the account.

create table public.terms_acceptances (
  user_id uuid not null references auth.users (id) on delete cascade,
  terms_version int not null check (terms_version between 1 and 10000),
  accepted_at timestamptz not null default now(),
  primary key (user_id, terms_version)
);

alter table public.terms_acceptances enable row level security;
revoke all on public.terms_acceptances from anon, authenticated, public;
grant select on public.terms_acceptances to authenticated;
grant all on public.terms_acceptances to service_role;

create policy "read your own agreement" on public.terms_acceptances
  for select to authenticated using (user_id = (select auth.uid()));

-- The only way in: the server sets who and when. Agreeing twice keeps the first date.
create function public.accept_terms(p_version int) returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  insert into public.terms_acceptances (user_id, terms_version)
  values (auth.uid(), p_version)
  on conflict do nothing;
end;
$$;

revoke all on function public.accept_terms(int) from public, anon;
grant execute on function public.accept_terms(int) to authenticated;

do $$
begin
  if has_function_privilege('anon', 'public.accept_terms(int)', 'EXECUTE') then
    raise exception 'anon can execute accept_terms';
  end if;
  if has_table_privilege('anon', 'public.terms_acceptances', 'SELECT')
     or has_table_privilege('authenticated', 'public.terms_acceptances', 'INSERT, UPDATE, DELETE, TRUNCATE') then
    raise exception 'clients have too much access to terms_acceptances';
  end if;
end;
$$;
