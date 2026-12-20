-- Families, children and family membership, with row-level security.
--
-- Access rule: a parent reads and writes everything in their own family. A linked student
-- reads only their own child row. Nobody sees another family. Clients never write
-- families or family_members directly: families come from ensure_family(), and members
-- arrive through server-side invite functions (Plan 5).
--
-- Every helper below is SECURITY DEFINER so policies can look up membership without
-- recursing through family_members' own policies. Each one pins search_path and is
-- executable by `authenticated` only.

-- ---------------------------------------------------------------------------
-- Tables (children before family_members, which references it)
-- ---------------------------------------------------------------------------

create table public.families (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table public.children (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  class_of int not null check (class_of between 2026 and 2040),
  photo_path text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Target for family_members' composite FK: a student can only be linked to a child
  -- in the same family.
  unique (id, family_id),
  -- The photo, if any, lives at exactly {family_id}/{child_id}.jpg. Stops a row from
  -- pointing at another family's object.
  constraint children_photo_path_check
    check (photo_path is null or photo_path = family_id::text || '/' || id::text || '.jpg')
);

create index children_family_id_idx on public.children (family_id);

create table public.family_members (
  family_id uuid not null references public.families (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('parent', 'student')),
  child_id uuid null references public.children (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (family_id, user_id),
  -- A user belongs to at most one family.
  unique (user_id),
  -- Students are linked to exactly one child; parents to none.
  check ((role = 'student') = (child_id is not null)),
  -- A student's child must be in the student's family.
  constraint family_members_child_same_family_fkey
    foreign key (child_id, family_id) references public.children (id, family_id) on delete cascade
);

create index family_members_child_id_idx on public.family_members (child_id);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Returns null instead of raising for anything that isn't a uuid, so storage policies
-- evaluate to false (not a 500) on malformed object names.
create function public.try_uuid(t text) returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return t::uuid;
exception when others then
  return null;
end;
$$;

create function public.is_family_parent(fid uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.family_members
    where family_id = fid and user_id = auth.uid() and role = 'parent'
  );
$$;

create function public.can_access_child(cid uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.children c
    join public.family_members m on m.family_id = c.family_id
    where c.id = cid
      and m.user_id = auth.uid()
      and (m.role = 'parent' or m.child_id = cid)
  );
$$;

-- Returns the caller's family, creating it (with the caller as parent) on first call.
-- The advisory lock makes two concurrent calls for the same user produce one family.
create function public.ensure_family() returns uuid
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
  if fid is not null then
    return fid;
  end if;

  insert into public.families default values returning id into fid;
  insert into public.family_members (family_id, user_id, role) values (fid, uid, 'parent');
  return fid;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers on children
-- ---------------------------------------------------------------------------

-- Max 6 children per family. Locks per family so two parallel inserts can't both pass
-- at 5. Security definer so the count sees every child regardless of the caller's RLS.
create function public.children_enforce_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- BEFORE triggers run ahead of RLS WITH CHECK. For a signed-in caller who isn't a
  -- parent of this family, skip the count and let RLS refuse the row, so outsiders can't
  -- learn whether some other family is full. (Service-role inserts have no auth.uid().)
  if auth.uid() is not null and not public.is_family_parent(new.family_id) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('children:' || new.family_id::text));
  if (select count(*) from public.children where family_id = new.family_id) >= 6 then
    raise exception 'A family can have at most 6 children' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create function public.children_before_update() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.family_id is distinct from old.family_id then
    raise exception 'A child cannot move to another family' using errcode = 'P0001';
  end if;
  if new.id is distinct from old.id then
    raise exception 'A child id cannot change' using errcode = 'P0001';
  end if;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

create trigger children_enforce_limit
  before insert on public.children
  for each row execute function public.children_enforce_limit();

create trigger children_before_update
  before update on public.children
  for each row execute function public.children_before_update();

-- ---------------------------------------------------------------------------
-- Grants. Supabase's default privileges give anon and authenticated everything on new
-- tables and functions; start from nothing and grant only what the policies need.
-- ---------------------------------------------------------------------------

revoke all on public.families, public.family_members, public.children from anon, authenticated, public;
grant all on public.families, public.family_members, public.children to service_role;

grant select on public.families to authenticated;
grant select on public.family_members to authenticated;
grant select, delete on public.children to authenticated;
-- No `id` on insert: child ids are always server-generated, so a client can't reuse a
-- deleted child's id to reach a leftover photo, or probe for existing ids.
grant insert (family_id, display_name, class_of, photo_path) on public.children to authenticated;
grant update (display_name, class_of, photo_path) on public.children to authenticated;

revoke all on function public.try_uuid(text) from public, anon;
revoke all on function public.is_family_parent(uuid) from public, anon;
revoke all on function public.can_access_child(uuid) from public, anon;
revoke all on function public.ensure_family() from public, anon;
revoke all on function public.children_enforce_limit() from public, anon, authenticated;
revoke all on function public.children_before_update() from public, anon, authenticated;

grant execute on function public.try_uuid(text) to authenticated, service_role;
grant execute on function public.is_family_parent(uuid) to authenticated, service_role;
grant execute on function public.can_access_child(uuid) to authenticated, service_role;
grant execute on function public.ensure_family() to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.children enable row level security;

-- families: parents read their own. No client insert/update/delete (ensure_family only).
create policy "Parents read their family"
  on public.families for select to authenticated
  using (public.is_family_parent(id));

-- family_members: you see your own row; parents see every member of their family.
-- No client writes.
create policy "Members read own row; parents read their family's members"
  on public.family_members for select to authenticated
  using (user_id = (select auth.uid()) or public.is_family_parent(family_id));

-- children
create policy "Parents and the linked student read a child"
  on public.children for select to authenticated
  -- is_family_parent first: can_access_child looks the child up with the statement's
  -- snapshot, which can't see a row being inserted, so INSERT ... RETURNING (supabase-js
  -- .insert().select()) would fail for parents. Same access either way.
  using (public.is_family_parent(family_id) or public.can_access_child(id));

create policy "Parents add children to their family"
  on public.children for insert to authenticated
  with check (public.is_family_parent(family_id));

create policy "Parents edit their family's children"
  on public.children for update to authenticated
  using (public.is_family_parent(family_id))
  with check (public.is_family_parent(family_id));

create policy "Parents delete their family's children"
  on public.children for delete to authenticated
  using (public.is_family_parent(family_id));

-- ---------------------------------------------------------------------------
-- Storage: private bucket child-photos, objects at {family_id}/{child_id}.jpg
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('child-photos', 'child-photos', false, 1048576, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Read: parents of the family, or the student linked to that child. Binds both path
-- segments to a live child row, so an orphaned {family}/{child}.jpg is unreadable by a
-- different family even if a child with the same id ever existed there.
-- TODO(security): server-side cleanup of child-photos objects when a child or family is deleted (delete policy needs the child row, so cascaded deletes orphan files).
create policy "child-photos: family reads"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'child-photos'
    and exists (
      select 1 from public.children c
      where c.id = public.try_uuid(split_part(split_part(name, '/', 2), '.', 1))
        and c.family_id = public.try_uuid(split_part(name, '/', 1))
        and public.can_access_child(c.id)
    )
  );

-- Write: parents only, only at exactly {family_id}/{child_id}.jpg for a child in that
-- family. The name-equality check rejects extra path segments or suffixes.
create policy "child-photos: parents upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'child-photos'
    and public.is_family_parent(public.try_uuid(split_part(name, '/', 1)))
    and exists (
      select 1 from public.children c
      where c.id = public.try_uuid(split_part(split_part(name, '/', 2), '.', 1))
        and c.family_id = public.try_uuid(split_part(name, '/', 1))
        and name = c.family_id::text || '/' || c.id::text || '.jpg'
    )
  );

create policy "child-photos: parents replace"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'child-photos'
    and public.is_family_parent(public.try_uuid(split_part(name, '/', 1)))
    and exists (
      select 1 from public.children c
      where c.id = public.try_uuid(split_part(split_part(name, '/', 2), '.', 1))
        and c.family_id = public.try_uuid(split_part(name, '/', 1))
        and name = c.family_id::text || '/' || c.id::text || '.jpg'
    )
  )
  with check (
    bucket_id = 'child-photos'
    and public.is_family_parent(public.try_uuid(split_part(name, '/', 1)))
    and exists (
      select 1 from public.children c
      where c.id = public.try_uuid(split_part(split_part(name, '/', 2), '.', 1))
        and c.family_id = public.try_uuid(split_part(name, '/', 1))
        and name = c.family_id::text || '/' || c.id::text || '.jpg'
    )
  );

-- Delete: parents only, same checks as upload. The child row must still exist, so app
-- code removes the photo before deleting the child row.
create policy "child-photos: parents delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'child-photos'
    and public.is_family_parent(public.try_uuid(split_part(name, '/', 1)))
    and exists (
      select 1 from public.children c
      where c.id = public.try_uuid(split_part(split_part(name, '/', 2), '.', 1))
        and c.family_id = public.try_uuid(split_part(name, '/', 1))
        and name = c.family_id::text || '/' || c.id::text || '.jpg'
    )
  );
