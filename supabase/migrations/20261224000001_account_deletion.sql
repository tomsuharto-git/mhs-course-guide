-- Deleting an account (Plan 6), by its owner or by the daily purge of unused accounts.
--
-- What goes:
--   * The family's last parent: the family and everything in it (children, plans, grades,
--     invites). Linked students keep their login and get a new, empty family, as when a parent
--     removes them.
--   * A co-parent or a student: only their own membership and login. The children stay.
-- private.delete_user is the only function that deletes an account. delete_account (the owner)
-- and private.purge_inactive_accounts (unused for four years) both go through it.
--
-- Photos can't be deleted from SQL: storage refuses it. The browser removes them first, and the
-- weekly sweep on the backup machine removes any that are left. Until then they are unreadable,
-- because every storage policy needs the child row.
--
-- Lock order: as in 20261223000001_invites.sql. User locks first, then the family locks, then
-- invite rows, then auth rows. These functions take more than one user lock, so they take them
-- all in one pass in key order (private.lock_users).

create extension if not exists pg_cron;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Takes the per-user locks for the given users in one fixed order. Sorted by the lock key
-- itself, so two users whose keys collide can't break the order.
create function private.lock_users(p_users uuid[]) returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  k int;
begin
  for k in
    select distinct hashtext(u::text) as key from unnest(p_users) as u where u is not null order by key
  loop
    perform pg_advisory_xact_lock(k);
  end loop;
end;
$$;

-- What deleting p_user would touch: their family, whether they are its only parent (so the
-- family goes too), and then its student logins. No row if they have no family.
create function private.deletion_scope(p_user uuid)
returns table (family_id uuid, last_parent boolean, students uuid[])
language sql
stable
security definer
set search_path = ''
as $$
  select me.family_id, only_parent.yes,
         case when only_parent.yes then array(
           select m.user_id from public.family_members m
           where m.family_id = me.family_id and m.role = 'student'
           order by m.user_id
         ) else '{}'::uuid[] end
  from public.family_members me
  cross join lateral (
    select me.role = 'parent' and not exists (
      select 1 from public.family_members m
      where m.family_id = me.family_id and m.role = 'parent' and m.user_id <> me.user_id
    ) as yes
  ) as only_parent
  where me.user_id = p_user;
$$;

-- Takes every lock that deleting p_user needs and returns the scope, which can't change until
-- the transaction ends: joining, leaving and removing all take these locks. The scope is read
-- before the locks, to know what to lock, and again after. If it changed meanwhile (the other
-- parent left, a student joined), nothing is deleted.
create function private.lock_deletion_scope(p_user uuid)
returns table (family_id uuid, last_parent boolean, students uuid[])
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  before record;
  after record;
begin
  select * into before from private.deletion_scope(p_user);
  perform private.lock_users(array_append(before.students, p_user));
  perform private.lock_families(array[before.family_id]);
  select * into after from private.deletion_scope(p_user);
  if after is distinct from before then
    raise exception 'Your family changed. Reload the page.' using errcode = 'P0001';
  end if;
  return query select after.family_id, after.last_parent, after.students;
end;
$$;

-- ---------------------------------------------------------------------------
-- Deleting
-- ---------------------------------------------------------------------------

create function private.delete_user(p_user uuid) returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  scope record;
  student record;
begin
  select * into scope from private.lock_deletion_scope(p_user);

  if scope.last_parent then
    -- Students out first (a user has one family at most), then the family and all it holds.
    for student in
      delete from public.family_members m
      where m.family_id = scope.family_id and m.role = 'student'
      returning m.user_id, m.display_name, m.email
    loop
      perform private.create_family_for(student.user_id, student.display_name, student.email);
    end loop;
    delete from public.families where id = scope.family_id;
  else
    delete from public.family_members where user_id = p_user;
  end if;

  -- The sign-in log has no foreign key to users, and its entries hold the email address.
  delete from auth.audit_log_entries
  where payload ->> 'actor_id' = p_user::text
     or payload -> 'traits' ->> 'user_id' = p_user::text;

  -- Sign-in flows in progress (PKCE) have no foreign key to users either, and can hold the
  -- Google tokens.
  delete from auth.flow_state where user_id = p_user;

  -- Cascades to sessions, identities, recorded activity and the invites they created. A sign-in
  -- token stays valid for up to an hour after this, but every function and policy needs a
  -- membership, and ensure_family can't make one for a user that doesn't exist (foreign key).
  delete from auth.users where id = p_user;
end;
$$;

-- What delete_account would delete for the caller, for the confirmation to name.
create function public.delete_account_preview() returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  scope record;
  kids jsonb := '[]';
begin
  if uid is null then
    raise exception 'delete_account_preview: not signed in' using errcode = '42501';
  end if;
  select * into scope from private.deletion_scope(uid);
  if scope.last_parent then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', display_name) order by created_at, id), '[]')
    into kids
    from public.children where family_id = scope.family_id;
  end if;
  return jsonb_build_object('deletes_family', coalesce(scope.last_parent, false),
                            'children', kids,
                            'student_logins', coalesce(cardinality(scope.students), 0));
end;
$$;

-- Deletes the caller's account. p_child_ids are the children the confirmation named: if they
-- aren't exactly the ones that would go now, nothing is deleted.
create function public.delete_account(p_child_ids uuid[]) returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  scope record;
  doomed uuid[] := '{}';
begin
  if uid is null then
    raise exception 'delete_account: not signed in' using errcode = '42501';
  end if;

  -- Includes the 'children:' lock, so no child can be added between this check and the delete.
  select * into scope from private.lock_deletion_scope(uid);
  if scope.last_parent then
    doomed := array(select id from public.children where family_id = scope.family_id order by id);
  end if;
  if p_child_ids is null
     or array(select distinct c from unnest(p_child_ids) as c order by c) <> doomed then
    raise exception 'Your family changed. Reload the page.' using errcode = 'P0001';
  end if;

  perform private.delete_user(uid);
end;
$$;

-- ---------------------------------------------------------------------------
-- Accounts unused for four years
-- ---------------------------------------------------------------------------

-- When each account was last used, recorded by the daily job. Signing out deletes the session
-- row, and session refreshes with it, so without this someone who stayed signed in for years and
-- then signed out would look unused. In public, not private, so that the weekly backup includes
-- it. Clients have no access at all.
create table public.user_activity (
  user_id uuid primary key references auth.users (id) on delete cascade,
  last_active_at timestamptz not null
);

alter table public.user_activity enable row level security;
revoke all on public.user_activity from anon, authenticated, public;
grant all on public.user_activity to service_role;

-- The latest of the recorded date, sign-in, creation and session refreshes (last_sign_in_at
-- doesn't move while a session stays open). refreshed_at is a timestamp without time zone,
-- written in UTC. Null for an unknown user.
create function private.last_active(p_user uuid) returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(u.last_sign_in_at, u.created_at,
                  (select a.last_active_at from public.user_activity a where a.user_id = u.id),
                  (select max(greatest(s.updated_at, s.refreshed_at at time zone 'UTC'))
                   from auth.sessions s where s.user_id = u.id))
  from auth.users u
  where u.id = p_user;
$$;

-- Whether the purge may delete p_user: unused since p_cutoff, and not the last parent of a
-- student who isn't (that would erase an active student's plan).
create function private.is_purgeable(p_user uuid, p_cutoff timestamptz) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.last_active(p_user) < p_cutoff, false)
     and not exists (
       select 1 from private.deletion_scope(p_user) d, unnest(d.students) as s
       where private.last_active(s) >= p_cutoff
     );
$$;

-- The daily job. Records when every account was last used, then deletes up to 100 unused
-- accounts, the longest unused first, and returns how many went.
create function private.purge_inactive_accounts() returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  cutoff timestamptz := now() - interval '4 years';
  candidates uuid[];
  fams uuid[];
  u uuid;
  done int := 0;
begin
  candidates := array(
    select id from auth.users
    where private.is_purgeable(id, cutoff)
    order by private.last_active(id), id
    limit 100
  );

  -- Locks last until the whole run commits, so taking them user by user would ask for a user
  -- lock while holding family locks and could deadlock with someone joining a family. Take
  -- them all first, in the usual order; delete_user then finds them already held.
  fams := array(select family_id from public.family_members where user_id = any(candidates));
  perform private.lock_users(candidates || array(
    select user_id from public.family_members where family_id = any(fams) and role = 'student'
  ));
  perform private.lock_families(fams);

  -- Record activity before deleting anything. If this fails, nothing is deleted. It comes after
  -- the locks above because it holds every user's row until the run commits, and user locks come
  -- before auth rows. SKIP LOCKED passes over a user who is being deleted right now, rather than
  -- waiting and then failing on the foreign key. A stored date only ever moves forward.
  insert into public.user_activity as a (user_id, last_active_at)
  select seen.id, seen.at
  from (
    select au.id, private.last_active(au.id) as at from auth.users au for key share skip locked
  ) as seen
  where seen.at is not null
  on conflict (user_id) do update
    set last_active_at = excluded.last_active_at
    where a.last_active_at < excluded.last_active_at;

  foreach u in array candidates loop
    begin
      -- Hold off a sign-in or a session refresh, then check again: they may have come back
      -- since the list was made, or an earlier delete may have left them the last parent.
      perform 1 from auth.users where id = u for update;
      perform 1 from auth.sessions where user_id = u for update;
      if private.is_purgeable(u, cutoff) then
        perform private.delete_user(u);
        done := done + 1;
      end if;
    exception when others then
      -- This user's changes are rolled back; tomorrow's run tries again.
      raise warning 'purge_inactive_accounts: % not deleted: % (%)', u, sqlerrm, sqlstate;
    end;
  end loop;
  return done;
end;
$$;

-- Daily at 09:17 UTC. The job runs as the role that applies this migration.
select cron.schedule('purge-inactive-accounts', '17 9 * * *', 'select private.purge_inactive_accounts()');

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.lock_users(uuid[]) from public, anon, authenticated;
revoke all on function private.deletion_scope(uuid) from public, anon, authenticated;
revoke all on function private.lock_deletion_scope(uuid) from public, anon, authenticated;
revoke all on function private.delete_user(uuid) from public, anon, authenticated;
revoke all on function private.last_active(uuid) from public, anon, authenticated;
revoke all on function private.is_purgeable(uuid, timestamptz) from public, anon, authenticated;
revoke all on function private.purge_inactive_accounts() from public, anon, authenticated;

revoke all on function public.delete_account_preview() from public, anon;
revoke all on function public.delete_account(uuid[]) from public, anon;
grant execute on function public.delete_account_preview() to authenticated;
grant execute on function public.delete_account(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Check: the RPCs are open to signed-in users only, and the private functions and
-- user_activity to no client.
-- ---------------------------------------------------------------------------

do $$
declare
  fn text;
  client text;
begin
  foreach fn in array array['public.delete_account_preview()', 'public.delete_account(uuid[])'] loop
    if has_function_privilege('anon', fn, 'EXECUTE') then
      raise exception 'anon can execute %', fn;
    end if;
    if not has_function_privilege('authenticated', fn, 'EXECUTE') then
      raise exception 'authenticated cannot execute %', fn;
    end if;
  end loop;

  foreach fn in array array[
    'private.lock_users(uuid[])', 'private.deletion_scope(uuid)', 'private.lock_deletion_scope(uuid)',
    'private.delete_user(uuid)', 'private.last_active(uuid)', 'private.is_purgeable(uuid, timestamptz)',
    'private.purge_inactive_accounts()'
  ] loop
    if has_function_privilege('authenticated', fn, 'EXECUTE') or has_function_privilege('anon', fn, 'EXECUTE') then
      raise exception 'clients can execute %', fn;
    end if;
  end loop;

  foreach client in array array['anon', 'authenticated'] loop
    if has_table_privilege(client, 'public.user_activity', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
       or has_any_column_privilege(client, 'public.user_activity', 'SELECT, INSERT, UPDATE, REFERENCES') then
      raise exception '% has access to user_activity', client;
    end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'public.user_activity'::regclass) then
    raise exception 'RLS is not enabled on public.user_activity';
  end if;
end;
$$;
