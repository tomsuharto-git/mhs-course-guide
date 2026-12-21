-- Family invites (Plan 5): a parent invites a co-parent, or a student for one child. Also
-- leaving a family, and a parent removing a student.
--
-- Access rule: only a family's parents create, list and revoke its invites. Whoever holds an
-- open link can join, once. Joining never mixes families: a caller who shares a family with
-- someone else must leave it first, and a caller who is alone in a family brings its children
-- along (the old, now-empty family is deleted). Nothing about a child is deleted by any of this.
--
-- The plain token exists only in the link. The table keeps its SHA-256 hash, so a database
-- read (or a backup) can't be turned into a working link. Clients never write the table:
-- every change goes through the functions below, which are SECURITY DEFINER, pin
-- search_path, and are executable by `authenticated` only.
--
-- Lock order, the same in every function, so two of them can't deadlock: the per-user lock
-- (hashtext(user_id), as ensure_family takes it), then per-family 'members:' and 'children:'
-- locks in sorted key order, then invite rows. accept_invite finds its invite without a lock,
-- takes the family locks, and only then locks the invite row; so when it deletes the old
-- family's invites, no other accept can be holding one of those rows while waiting for the
-- old family's lock. revoke_invite locks one invite row and takes no other lock; create_invite
-- takes the user lock, then its own per-family 'invites:' key, which nothing else takes.

-- ---------------------------------------------------------------------------
-- Member names, so parents can see who is in the family
-- ---------------------------------------------------------------------------

alter table public.family_members
  add column display_name text null check (char_length(display_name) <= 80),
  add column email text null check (char_length(email) <= 320);

-- Google puts the name in full_name; some providers use name.
update public.family_members m
set display_name = left(nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name')), ''), 80),
    email = left(u.email, 320)
from auth.users u
where u.id = m.user_id;

-- No grant changes on family_members: clients still only select, so nobody can rename
-- themselves or anyone else except through their own sign-in token.

-- The caller's name and email from their sign-in token (refreshed by Supabase on every
-- token refresh). Truncated rather than refused: a long Google name must not block sign-in.
create function private.jwt_display_name() returns text
language sql
stable
set search_path = ''
as $$
  select left(nullif(btrim(coalesce(auth.jwt() -> 'user_metadata' ->> 'full_name',
                                    auth.jwt() -> 'user_metadata' ->> 'name')), ''), 80);
$$;

create function private.jwt_email() returns text
language sql
stable
set search_path = ''
as $$
  select left(nullif(btrim(auth.jwt() ->> 'email'), ''), 320);
$$;

-- Creates a family with p_user as its only parent. Callers hold p_user's lock and have made
-- sure p_user has no membership (user_id is unique, so a mistake fails loudly).
create function private.create_family_for(p_user uuid, p_name text, p_email text) returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  fid uuid;
begin
  insert into public.families default values returning id into fid;
  insert into public.family_members (family_id, user_id, role, display_name, email)
  values (fid, p_user, 'parent', p_name, p_email);
  return fid;
end;
$$;

-- Same contract as before (find or create the caller's family, one per user under the
-- advisory lock), and now also copies the caller's name and email from the sign-in token.
create or replace function public.ensure_family() returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  fid uuid;
begin
  if uid is null then
    raise exception 'ensure_family: not signed in' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext(uid::text));

  select family_id into fid from public.family_members where user_id = uid;
  if fid is null then
    fid := private.create_family_for(uid, null, null);
  end if;

  update public.family_members
  set display_name = private.jwt_display_name(),
      email = private.jwt_email()
  where user_id = uid
    and (display_name is distinct from private.jwt_display_name()
         or email is distinct from private.jwt_email());
  return fid;
end;
$$;

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table public.family_invites (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  role text not null check (role in ('parent', 'student')),
  child_id uuid null,
  -- A student invite is for one child of the same family; deleting the child deletes it.
  constraint family_invites_child_same_family_fkey
    foreign key (child_id, family_id) references public.children (id, family_id) on delete cascade,
  check ((role = 'student') = (child_id is not null)),
  -- sha256 hex of the token. Never granted to clients.
  token_hash text not null unique,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_by uuid null references auth.users (id) on delete set null,
  used_at timestamptz null,
  revoked_at timestamptz null
);

create index family_invites_family_id_idx on public.family_invites (family_id);

alter table public.family_invites enable row level security;

create policy "Parents read their family's invites"
  on public.family_invites for select to authenticated
  using (private.is_family_parent(family_id));

-- Start from nothing. Every column but token_hash is readable; no client writes.
revoke all on public.family_invites from anon, authenticated, public;
grant all on public.family_invites to service_role;
grant select (id, family_id, role, child_id, created_by, created_at, expires_at, used_by, used_at, revoked_at)
  on public.family_invites to authenticated;

-- ---------------------------------------------------------------------------
-- children: a child may now move family, but only inside accept_invite
-- ---------------------------------------------------------------------------

-- accept_invite sets mhs.moving_children for its own transaction only. Clients can't reach
-- this path anyway: they have no update grant on children.family_id.
create or replace function public.children_before_update() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.family_id is distinct from old.family_id then
    if coalesce(current_setting('mhs.moving_children', true), '') <> 'on' then
      raise exception 'A child cannot move to another family' using errcode = 'P0001';
    end if;
    -- The photo lives at {family_id}/{child_id}.jpg, which no longer matches (and would fail
    -- children_photo_path_check). The browser re-uploads it at the new path after joining.
    -- TODO(security): the old object stays behind, unreadable; same cleanup as the orphaned
    -- photos TODO in 20261220000001.
    new.photo_path := null;
  end if;
  if new.id is distinct from old.id then
    raise exception 'A child id cannot change' using errcode = 'P0001';
  end if;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

create function private.invite_token_hash(p_token text) returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- Takes the per-family locks for the given families in one fixed order: every 'members:'
-- key, then every 'children:' key, each sorted. 'children:' is the key
-- children_enforce_limit uses, so no child can be added to either family meanwhile.
create function private.lock_families(p_families uuid[]) returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  k text;
begin
  for k in
    select kind || ':' || f::text
    from unnest(p_families) as f, unnest(array['members', 'children']) with ordinality as t(kind, n)
    where f is not null
    group by kind, n, f
    order by n, f::text
  loop
    perform pg_advisory_xact_lock(hashtext(k));
  end loop;
end;
$$;

create function public.create_invite(p_role text, p_child_id uuid default null) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  fid uuid;
  my_role text;
  token text;
  new_id uuid;
  expires timestamptz;
begin
  if uid is null then
    raise exception 'create_invite: only a parent can invite' using errcode = '42501';
  end if;
  -- Same per-user lock as the other functions, so the membership read here is current.
  perform pg_advisory_xact_lock(hashtext(uid::text));
  select family_id, role into fid, my_role from public.family_members where user_id = uid;
  if fid is null or my_role <> 'parent' then
    raise exception 'create_invite: only a parent can invite' using errcode = '42501';
  end if;

  if p_role is null or p_role not in ('parent', 'student') then
    raise exception 'create_invite: role must be parent or student' using errcode = '22023';
  end if;
  if p_role = 'parent' and p_child_id is not null then
    raise exception 'create_invite: a parent invite has no child' using errcode = '22023';
  end if;
  if p_role = 'student' then
    if p_child_id is null then
      raise exception 'create_invite: a student invite needs a child' using errcode = '22023';
    end if;
    -- Same error for another family's child and for no such child: nothing to learn.
    if not exists (select 1 from public.children where id = p_child_id and family_id = fid) then
      raise exception 'create_invite: no such child in your family' using errcode = '42501';
    end if;
  end if;

  -- Per family, so two parallel calls can't both pass at 9.
  perform pg_advisory_xact_lock(hashtext('invites:' || fid::text));
  if (select count(*) from public.family_invites
      where family_id = fid and used_at is null and revoked_at is null and expires_at > now()) >= 10 then
    raise exception 'A family can have at most 10 open invites.' using errcode = 'P0001';
  end if;

  -- 244 random bits from the built-in generator; no pgcrypto needed.
  token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.family_invites (family_id, role, child_id, token_hash, created_by, expires_at)
  values (fid, p_role, p_child_id, private.invite_token_hash(token), uid, now() + interval '7 days')
  returning id, expires_at into new_id, expires;

  return jsonb_build_object('id', new_id, 'token', token, 'expires_at', expires);
end;
$$;

-- What accept_invite would do for this caller, without locks or writes. Names are given
-- only for an invite that can still be used, so a stale link reveals nothing.
create function public.invite_preview(p_token text) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  inv public.family_invites%rowtype;
  old_fid uuid;
  moves int := 0;
  status text;
  inviter text;
  child text;
begin
  if uid is null then
    raise exception 'invite_preview: not signed in' using errcode = '42501';
  end if;

  select * into inv from public.family_invites where token_hash = private.invite_token_hash(p_token);
  if not found then
    return jsonb_build_object('role', null, 'inviter_name', null, 'child_name', null,
                              'moves_children', 0, 'status', 'invalid');
  end if;

  -- Same order of checks as accept_invite.
  if inv.revoked_at is not null then
    status := 'revoked';
  elsif inv.used_at is not null then
    status := 'used';
  elsif inv.expires_at <= now() then
    status := 'expired';
  else
    select family_id into old_fid from public.family_members where user_id = uid;
    if old_fid = inv.family_id then
      status := 'already_member';
    elsif exists (select 1 from public.family_members where family_id = old_fid and user_id <> uid) then
      status := 'shared_family';
    else
      if old_fid is not null then
        select count(*) into moves from public.children where family_id = old_fid;
      end if;
      if (select count(*) from public.children where family_id = inv.family_id) + moves > 6 then
        status := 'too_many_children';
      else
        status := 'ok';
      end if;
    end if;

    select display_name into inviter from public.family_members
    where user_id = inv.created_by and family_id = inv.family_id;
    select display_name into child from public.children where id = inv.child_id;
  end if;

  return jsonb_build_object('role', inv.role, 'inviter_name', inviter, 'child_name', child,
                            'moves_children', moves, 'status', status);
end;
$$;

create function public.accept_invite(p_token text) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  inv public.family_invites%rowtype;
  old_fid uuid;
  old_count int := 0;
  moved uuid[] := '{}';
begin
  if uid is null then
    raise exception 'accept_invite: not signed in' using errcode = '42501';
  end if;
  -- Serialises with ensure_family, leave_family and remove_student for this user.
  perform pg_advisory_xact_lock(hashtext(uid::text));

  -- Find the invite (no lock yet) to learn which family to lock.
  select * into inv from public.family_invites
  where token_hash = private.invite_token_hash(p_token);
  if not found then
    raise exception 'This invite link is not valid.' using errcode = 'P0001';
  end if;

  -- The caller's membership can't change under us (every writer takes the user lock).
  select family_id into old_fid from public.family_members where user_id = uid;
  -- No one joins either family, and no child is added to either, until this commits.
  perform private.lock_families(array[old_fid, inv.family_id]);
  perform 1 from public.family_members where user_id = uid for update;

  -- Now the row lock, which makes an invite single-use: a second accept waits here, then sees
  -- used_at. Re-read: the invite may have been used, revoked or deleted (its family joined
  -- another one) while this waited for the family locks.
  select * into inv from public.family_invites where id = inv.id for update;
  if not found then
    raise exception 'This invite link is not valid.' using errcode = 'P0001';
  end if;
  if inv.revoked_at is not null then
    raise exception 'This invite was cancelled.' using errcode = 'P0001';
  end if;
  if inv.used_at is not null then
    raise exception 'This invite link has already been used.' using errcode = 'P0001';
  end if;
  if inv.expires_at <= now() then
    raise exception 'This invite link has expired.' using errcode = 'P0001';
  end if;

  if old_fid = inv.family_id then
    -- The invite stays open for the person it was meant for.
    raise exception 'You are already in this family.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.family_members where family_id = old_fid and user_id <> uid) then
    raise exception 'You share a family with someone else. Leave it before joining another.'
      using errcode = 'P0001';
  end if;
  if old_fid is not null then
    select count(*) into old_count from public.children where family_id = old_fid;
  end if;
  if (select count(*) from public.children where family_id = inv.family_id) + old_count > 6 then
    raise exception 'Joining would give the family more than 6 children.' using errcode = 'P0001';
  end if;

  if old_fid is not null then
    -- The old family is going away. Its invites go first: a student invite's foreign key
    -- names (child, old family) and would block the move.
    delete from public.family_invites where family_id = old_fid;
    -- Membership before the move, for the same reason (a student row names its child's family).
    delete from public.family_members where user_id = uid;

    perform set_config('mhs.moving_children', 'on', true);
    with m as (
      update public.children set family_id = inv.family_id where family_id = old_fid returning id
    )
    select coalesce(array_agg(id order by id), '{}') into moved from m;
    perform set_config('mhs.moving_children', 'off', true);

    -- Empty now. Enrollments and grades hang off the children, which moved, so nothing else goes.
    delete from public.families where id = old_fid;
  end if;

  insert into public.family_members (family_id, user_id, role, child_id, display_name, email)
  values (inv.family_id, uid, inv.role, inv.child_id, private.jwt_display_name(), private.jwt_email());

  update public.family_invites set used_by = uid, used_at = now() where id = inv.id;

  return jsonb_build_object('family_id', inv.family_id, 'role', inv.role, 'child_id', inv.child_id,
                            'moved_child_ids', to_jsonb(moved));
end;
$$;

create function public.revoke_invite(p_invite_id uuid) returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  fid uuid;
begin
  select family_id into fid from public.family_invites where id = p_invite_id;
  -- Same error for no such invite and for someone else's: nothing to learn.
  if fid is null or not private.is_family_parent(fid) then
    raise exception 'revoke_invite: not your invite' using errcode = '42501';
  end if;
  -- A used or already revoked invite is left as it is.
  update public.family_invites
  set revoked_at = now()
  where id = p_invite_id and used_at is null and revoked_at is null;
end;
$$;

-- Leaves the caller's family and returns their new, empty one (so no page ever meets a user
-- without a family). The last parent can't leave in this version.
create function public.leave_family() returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  fid uuid;
  my_role text;
begin
  if uid is null then
    raise exception 'leave_family: not signed in' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));

  select family_id into fid from public.family_members where user_id = uid;
  if fid is not null then
    -- Two parents leaving at once can't both see the other one still there.
    perform private.lock_families(array[fid]);
    select role into my_role from public.family_members where user_id = uid;
    if my_role = 'parent' and not exists (
      select 1 from public.family_members where family_id = fid and role = 'parent' and user_id <> uid
    ) then
      raise exception 'You are the only parent in this family.' using errcode = 'P0001';
    end if;
    delete from public.family_members where user_id = uid;
    -- A parent who left can no longer let anyone in: their open invites are cancelled.
    update public.family_invites
    set revoked_at = now()
    where family_id = fid and created_by = uid and used_at is null and revoked_at is null;
  end if;

  return private.create_family_for(uid, private.jwt_display_name(), private.jwt_email());
end;
$$;

-- A parent removes a student member. The student gets a new empty family; the child and all
-- its data stay. Parents can't remove other parents in this version.
create function public.remove_student(p_user_id uuid) returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  fid uuid;
  gone public.family_members%rowtype;
begin
  select family_id into fid from public.family_members where user_id = uid and role = 'parent';
  if uid is null or fid is null then
    raise exception 'remove_student: only a parent can remove a student' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_user_id::text));
  perform private.lock_families(array[fid]);
  -- Still a parent of that family once the locks are held.
  if not private.is_family_parent(fid) then
    raise exception 'remove_student: only a parent can remove a student' using errcode = '42501';
  end if;

  delete from public.family_members
  where user_id = p_user_id and family_id = fid and role = 'student'
  returning * into gone;
  if not found then
    raise exception 'That student is not in your family.' using errcode = 'P0001';
  end if;

  -- Students can't create invites, so this finds nothing today; kept so a removed member never
  -- leaves a working link behind.
  update public.family_invites
  set revoked_at = now()
  where family_id = fid and created_by = p_user_id and used_at is null and revoked_at is null;

  perform private.create_family_for(p_user_id, gone.display_name, gone.email);
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.jwt_display_name() from public, anon, authenticated;
revoke all on function private.jwt_email() from public, anon, authenticated;
revoke all on function private.create_family_for(uuid, text, text) from public, anon, authenticated;
revoke all on function private.invite_token_hash(text) from public, anon, authenticated;
revoke all on function private.lock_families(uuid[]) from public, anon, authenticated;

revoke all on function public.create_invite(text, uuid) from public, anon;
revoke all on function public.invite_preview(text) from public, anon;
revoke all on function public.accept_invite(text) from public, anon;
revoke all on function public.revoke_invite(uuid) from public, anon;
revoke all on function public.leave_family() from public, anon;
revoke all on function public.remove_student(uuid) from public, anon;
revoke all on function public.ensure_family() from public, anon;

grant execute on function public.create_invite(text, uuid) to authenticated;
grant execute on function public.invite_preview(text) to authenticated;
grant execute on function public.accept_invite(text) to authenticated;
grant execute on function public.revoke_invite(uuid) to authenticated;
grant execute on function public.leave_family() to authenticated;
grant execute on function public.remove_student(uuid) to authenticated;
grant execute on function public.ensure_family() to authenticated;

-- ---------------------------------------------------------------------------
-- Check: no new function is open to anon, the private helpers aren't callable by clients,
-- and the token hash isn't readable.
-- ---------------------------------------------------------------------------

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.create_invite(text, uuid)', 'public.invite_preview(text)', 'public.accept_invite(text)',
    'public.revoke_invite(uuid)', 'public.leave_family()', 'public.remove_student(uuid)',
    'public.ensure_family()'
  ] loop
    if has_function_privilege('anon', fn, 'EXECUTE') then
      raise exception 'anon can execute %', fn;
    end if;
    if not has_function_privilege('authenticated', fn, 'EXECUTE') then
      raise exception 'authenticated cannot execute %', fn;
    end if;
  end loop;

  foreach fn in array array[
    'private.jwt_display_name()', 'private.jwt_email()', 'private.create_family_for(uuid, text, text)',
    'private.invite_token_hash(text)', 'private.lock_families(uuid[])'
  ] loop
    if has_function_privilege('authenticated', fn, 'EXECUTE') or has_function_privilege('anon', fn, 'EXECUTE') then
      raise exception 'clients can execute %', fn;
    end if;
  end loop;

  if has_column_privilege('authenticated', 'public.family_invites', 'token_hash', 'SELECT')
     or has_column_privilege('anon', 'public.family_invites', 'token_hash', 'SELECT') then
    raise exception 'clients can read family_invites.token_hash';
  end if;
  if has_table_privilege('authenticated', 'public.family_invites', 'INSERT, UPDATE, DELETE') then
    raise exception 'clients can write family_invites';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.family_invites'::regclass) then
    raise exception 'RLS is not enabled on public.family_invites';
  end if;
  if has_column_privilege('authenticated', 'public.children', 'family_id', 'UPDATE') then
    raise exception 'authenticated can update children.family_id';
  end if;
end;
$$;
