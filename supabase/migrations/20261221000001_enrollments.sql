-- Each child's four-year plan: one row per course in a grade.
--
-- Access rule: whoever can access the child (its family's parents, or the student linked to
-- it) reads and writes its enrollments. Nobody else sees them. Clients save through
-- save_enrollments(), which applies a batch of removes and upserts in one transaction.
--
-- This migration also moves the two policy helpers, is_family_parent and can_access_child,
-- out of the API-exposed `public` schema into `private`, so they can't be called over
-- PostgREST (Supabase's Security Advisor flagged them).

-- ---------------------------------------------------------------------------
-- Schema `private`: not in config.toml api.schemas, so PostgREST never exposes it.
-- Policies evaluate as the caller, so `authenticated` needs usage; anon gets nothing.
-- ---------------------------------------------------------------------------

-- `if not exists`: harmless if a project already has one.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated, service_role;

-- Moving a function keeps its OID, so every policy that calls it (families,
-- family_members, children, and the four child-photos storage policies) now calls
-- private.* without being recreated: policies store the function by OID, not by name.
-- The DO block at the end of this file checks it. Function *bodies* look names up at run
-- time, so children_enforce_limit is redefined below.
alter function public.is_family_parent(uuid) set schema private;
alter function public.can_access_child(uuid) set schema private;

-- Execute grants travel with the functions; restate them so this file is the record.
revoke all on function private.is_family_parent(uuid) from public, anon;
revoke all on function private.can_access_child(uuid) from public, anon;
grant execute on function private.is_family_parent(uuid) to authenticated, service_role;
grant execute on function private.can_access_child(uuid) to authenticated, service_role;

create or replace function public.children_enforce_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- BEFORE triggers run ahead of RLS WITH CHECK. For a signed-in caller who isn't a
  -- parent of this family, skip the count and let RLS refuse the row, so outsiders can't
  -- learn whether some other family is full. (Service-role inserts have no auth.uid().)
  if auth.uid() is not null and not private.is_family_parent(new.family_id) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('children:' || new.family_id::text));
  if (select count(*) from public.children where family_id = new.family_id) >= 6 then
    raise exception 'A family can have at most 6 children' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table public.enrollments (
  -- Client-generated, so a retried save upserts the same row instead of adding a copy.
  id uuid primary key,
  child_id uuid not null references public.children (id) on delete cascade,
  grade_level int not null check (grade_level between 9 and 12),
  position int not null check (position >= 0),
  -- Catalog course id; null for a course that isn't listed. Never a course code.
  course_id text null,
  -- name, credits, level, department and fulfills are copied from the catalog when the
  -- course is added, so the plan still reads correctly (and still counts toward graduation
  -- requirements) if the course leaves a later catalog. A course that isn't listed has
  -- department 'custom' and fulfills nothing.
  name text not null check (char_length(name) between 1 and 120),
  credits numeric(4, 2) not null check (credits between 0 and 40),
  level text not null check (level in ('academic', 'honors', 'high-honors', 'ap', 'resource')),
  department text not null check (char_length(department) between 1 and 40),
  fulfills text[] not null default '{}' check (cardinality(fulfills) <= 10),
  term text not null default 'full-year' check (term in ('full-year', 's1', 's2', 'quarter')),
  confirmed boolean not null default false,
  level_override text null
    check (level_override in ('academic', 'honors', 'high-honors', 'ap', 'resource')),
  -- Set by the trigger from auth.uid(). Service-role inserts (no auth.uid()) must supply it.
  updated_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index enrollments_child_id_idx on public.enrollments (child_id);

-- The same catalog course at most once per child per grade. Unlisted courses can repeat.
create unique index enrollments_child_grade_course_key
  on public.enrollments (child_id, grade_level, course_id)
  where course_id is not null;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Max 60 enrollments per child. Same shape as children_enforce_limit: a per-child lock so
-- parallel saves can't both pass at 59, and security definer so the count sees every row.
create function public.enrollments_enforce_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Outsiders skip the count and RLS refuses the row, so they learn nothing about it.
  if auth.uid() is not null and not private.can_access_child(new.child_id) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('enrollments:' || new.child_id::text));
  -- INSERT ... ON CONFLICT (id) DO UPDATE fires this trigger before it finds the
  -- conflict. A row that already exists becomes an update, not a new row, so it must not
  -- count against the cap (otherwise a retried save fails once a child is at 60).
  if exists (select 1 from public.enrollments where id = new.id) then
    return new;
  end if;
  if (select count(*) from public.enrollments where child_id = new.child_id) >= 60 then
    raise exception 'A child can have at most 60 enrollments' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Server-controlled columns: updated_by is always the caller, timestamps are the
-- server's, and a row never changes id or child.
create function public.enrollments_before_write() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.child_id is distinct from old.child_id then
      raise exception 'An enrollment cannot move to another child' using errcode = 'P0001';
    end if;
    if new.id is distinct from old.id then
      raise exception 'An enrollment id cannot change' using errcode = 'P0001';
    end if;
    new.created_at := old.created_at;
    -- Service-role writes have no auth.uid(); keep the last real editor.
    new.updated_by := coalesce(auth.uid(), old.updated_by);
  else
    new.created_at := now();
    new.updated_by := coalesce(auth.uid(), new.updated_by);
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger enrollments_enforce_limit
  before insert on public.enrollments
  for each row execute function public.enrollments_enforce_limit();

create trigger enrollments_before_write
  before insert or update on public.enrollments
  for each row execute function public.enrollments_before_write();

-- ---------------------------------------------------------------------------
-- Batch save
-- ---------------------------------------------------------------------------

-- Applies one save from the planner: removes, then upserts, then moves, all for p_child, in
-- one transaction (a function call is a single statement). Runs as the caller, so RLS
-- applies to every row it touches.
--
-- p_moves is for rows whose only change is their place in the list (a course above them
-- was removed, say): [{id, position}]. A move updates `position` and nothing else, and
-- skips an id that no longer exists. So a tab with a stale copy can't use a reorder to
-- reset fields another parent changed (un-Confirm a course) or bring back a row another
-- parent deleted. Anything else about a row goes in p_upserts, which writes the whole row.
create function public.save_enrollments(
  p_child uuid,
  p_removes uuid[],
  p_upserts jsonb,
  p_moves jsonb default null
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  wanted int;
  done int;
begin
  -- An error, not a silent no-op, for a child the caller can't reach (or no session).
  if p_child is null or not private.can_access_child(p_child) then
    raise exception 'save_enrollments: no access to this child' using errcode = '42501';
  end if;

  -- Validate before deleting anything: a malformed payload (an object, a scalar, a
  -- double-encoded string) must fail the whole save, not turn a remove-plus-upsert into a
  -- silent loss of the row.
  if p_upserts is not null and jsonb_typeof(p_upserts) <> 'array' then
    raise exception 'save_enrollments: p_upserts must be a JSON array or null'
      using errcode = '22023';
  end if;
  if p_moves is not null and jsonb_typeof(p_moves) <> 'array' then
    raise exception 'save_enrollments: p_moves must be a JSON array or null'
      using errcode = '22023';
  end if;

  delete from public.enrollments
  where child_id = p_child
    and id = any(coalesce(p_removes, '{}'::uuid[]));

  if p_upserts is not null and jsonb_array_length(p_upserts) > 0 then
    wanted := jsonb_array_length(p_upserts);

    -- An existing id must keep its catalog course (course_id is not updatable). A different
    -- course is a new enrollment with a new id; refuse the swap rather than store the new
    -- course's name/credits/level under the old course_id. Runs after the delete, so an id
    -- removed in this same call may come back as a fresh row.
    if exists (
      select 1
      from jsonb_to_recordset(p_upserts) as x(id uuid, course_id text)
      join public.enrollments e on e.id = x.id
      where e.child_id = p_child
        and e.course_id is distinct from x.course_id
    ) then
      raise exception 'save_enrollments: an existing enrollment cannot change course; use a new id'
        using errcode = '22023';
    end if;

    insert into public.enrollments as e
      (id, child_id, grade_level, position, course_id, name, credits, level, department, fulfills,
       term, confirmed, level_override)
    select
      x.id, p_child, x.grade_level, x.position, x.course_id, x.name, x.credits, x.level,
      x.department, coalesce(x.fulfills, '{}'),
      coalesce(x.term, 'full-year'), coalesce(x.confirmed, false), x.level_override
    from jsonb_to_recordset(p_upserts) as x(
      id uuid, grade_level int, position int, course_id text, name text, credits numeric,
      level text, department text, fulfills text[], term text, confirmed boolean, level_override text
    )
    on conflict (id) do update
      set grade_level = excluded.grade_level,
          position = excluded.position,
          name = excluded.name,
          credits = excluded.credits,
          level = excluded.level,
          department = excluded.department,
          fulfills = excluded.fulfills,
          term = excluded.term,
          confirmed = excluded.confirmed,
          level_override = excluded.level_override
      -- child_id and course_id are never updated. An id that already belongs to another
      -- child (invisible to the caller under RLS, so the pre-check above can't see it) is
      -- skipped here and caught by the row count below, so it can't be claimed or moved. The
      -- course_id condition backs up the pre-check against a concurrent writer.
      where e.child_id = p_child
        and e.course_id is not distinct from excluded.course_id;

    get diagnostics done = row_count;
    if done <> wanted then
      raise exception 'save_enrollments: % of % rows belong to another child', wanted - done, wanted
        using errcode = '42501';
    end if;
  end if;

  -- Position only. A row deleted meanwhile (or one that belongs to another child) matches
  -- nothing and is skipped: a reorder never recreates a row.
  if p_moves is not null and jsonb_array_length(p_moves) > 0 then
    update public.enrollments as e
    set position = x.position
    from jsonb_to_recordset(p_moves) as x(id uuid, position int)
    where e.id = x.id
      and e.child_id = p_child
      and e.position is distinct from x.position;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants. Start from nothing (Supabase's default privileges give anon and authenticated
-- everything) and grant only what the policies and the save need.
-- ---------------------------------------------------------------------------

revoke all on public.enrollments from anon, authenticated, public;
grant all on public.enrollments to service_role;

grant select, delete on public.enrollments to authenticated;
-- No updated_by, created_at or updated_at: the trigger owns them.
grant insert (id, child_id, grade_level, position, course_id, name, credits, level, department, fulfills,
              term, confirmed, level_override)
  on public.enrollments to authenticated;
-- No id, child_id or course_id: a row never moves, and a different catalog course is a new
-- enrollment with a new id.
grant update (grade_level, position, name, credits, level, department, fulfills, term, confirmed,
              level_override)
  on public.enrollments to authenticated;

revoke all on function public.save_enrollments(uuid, uuid[], jsonb, jsonb) from public, anon;
revoke all on function public.enrollments_enforce_limit() from public, anon, authenticated;
revoke all on function public.enrollments_before_write() from public, anon, authenticated;
grant execute on function public.save_enrollments(uuid, uuid[], jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.enrollments enable row level security;

create policy "Family reads a child's enrollments"
  on public.enrollments for select to authenticated
  using (private.can_access_child(child_id));

create policy "Family adds a child's enrollments"
  on public.enrollments for insert to authenticated
  with check (private.can_access_child(child_id));

create policy "Family edits a child's enrollments"
  on public.enrollments for update to authenticated
  using (private.can_access_child(child_id))
  with check (private.can_access_child(child_id));

create policy "Family removes a child's enrollments"
  on public.enrollments for delete to authenticated
  using (private.can_access_child(child_id));

-- ---------------------------------------------------------------------------
-- Check: nothing still calls the helpers by their old public names.
-- ---------------------------------------------------------------------------

do $$
declare
  stale text;
begin
  -- pg_policies deparses calls relative to this migration's search_path (which has public,
  -- not private). So a helper still in public would print unqualified, and one in private
  -- prints as private.<name>. Any mention not preceded by "private." is stale.
  select string_agg(schemaname || '.' || tablename || ': ' || policyname, ', ') into stale
  from pg_policies
  where regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
                       'private\.(is_family_parent|can_access_child)', '', 'g')
        ~ '(is_family_parent|can_access_child)';
  if stale is not null then
    raise exception 'policies still call helpers outside private: %', stale;
  end if;

  select string_agg(p.oid::regprocedure::text, ', ') into stale
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.prosrc ~ 'public\.(is_family_parent|can_access_child)';
  if stale is not null then
    raise exception 'functions still call public helpers: %', stale;
  end if;
end;
$$;
