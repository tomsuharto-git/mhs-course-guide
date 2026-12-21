-- Grades per marking period, and the grading fields on each enrollment (Plan 4).
--
-- Access rule: same as enrollments. Whoever can access the child (its family's parents, or
-- the student linked to it) reads and writes the grades of that child's enrollments. Nobody
-- else sees them.
--
-- The grading columns on enrollments are written by plain updates, never by
-- save_enrollments: its upsert lists the columns it sets, and these aren't among them, so a
-- planner save never resets a grade-related field.

-- ---------------------------------------------------------------------------
-- Grading columns on enrollments
-- ---------------------------------------------------------------------------

alter table public.enrollments
  -- False for a course the family wants left out of the GPA (pass/fail, say).
  add column counts_in_gpa boolean not null default true,
  -- The final grade on the report card, when it isn't the average of the periods.
  add column final_override numeric(5, 2) null check (final_override between 0 and 100),
  -- The course is over: its grades are final.
  add column finished boolean not null default false,
  -- The one marking period a quarter course runs in. Null until the family picks it.
  -- TODO(api): nothing stops setting it on a course that isn't a quarter course (harmless:
  -- only quarter courses read it).
  add column quarter_period text null check (quarter_period in ('MP1', 'MP2', 'MP3', 'MP4')),
  -- The course as the school's grade portal (Genesis) names it, for matching imports.
  add column genesis_name text null check (char_length(genesis_name) <= 120),
  add column genesis_code text null check (char_length(genesis_code) <= 20);

-- Added to the update grant from 20261221000001; insert is unchanged (new rows take the
-- defaults, and save_enrollments doesn't name these columns).
grant update (counts_in_gpa, final_override, finished, quarter_period, genesis_name, genesis_code)
  on public.enrollments to authenticated;

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table public.grades (
  enrollment_id uuid not null references public.enrollments (id) on delete cascade,
  period text not null check (period in ('MP1', 'MP2', 'MP3', 'MP4')),
  percent numeric(5, 2) not null check (percent between 0 and 100),
  source text not null default 'manual' check (source in ('manual', 'genesis')),
  -- Set by the trigger from auth.uid(). Service-role inserts (no auth.uid()) must supply it.
  updated_by uuid not null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (enrollment_id, period)
);

-- ---------------------------------------------------------------------------
-- Trigger
-- ---------------------------------------------------------------------------

-- updated_by is always the caller and updated_at the server's. A grade never moves to
-- another enrollment or period (see the update grant for why those columns are granted).
-- A grade must fall in a
-- marking period the course has: a semester course has two, a quarter course only the one
-- the family picked.
--
-- Security definer so it can read the enrollment's term. For a signed-in caller who can't
-- access the enrollment's child it checks nothing and lets RLS refuse the row, so outsiders
-- can't learn a course's term (same pattern as enrollments_enforce_limit).
create function public.grades_before_write() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  e record;
begin
  if tg_op = 'UPDATE' then
    if new.enrollment_id is distinct from old.enrollment_id or new.period is distinct from old.period then
      raise exception 'A grade cannot move to another course or marking period' using errcode = 'P0001';
    end if;
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();

  select child_id, term, quarter_period into e
  from public.enrollments
  where id = new.enrollment_id;
  -- No such enrollment: RLS (for a signed-in caller) or the foreign key refuses the row.
  if not found then
    return new;
  end if;
  if auth.uid() is not null and not private.can_access_child(e.child_id) then
    return new;
  end if;

  if e.term = 'quarter' then
    if e.quarter_period is null then
      raise exception 'Pick which marking period this quarter course runs in' using errcode = 'P0001';
    end if;
    if new.period <> e.quarter_period then
      raise exception 'This course has no %', new.period using errcode = 'P0001';
    end if;
  elsif (e.term = 's1' and new.period in ('MP3', 'MP4'))
     or (e.term = 's2' and new.period in ('MP1', 'MP2')) then
    raise exception 'This course has no %', new.period using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create trigger grades_before_write
  before insert or update on public.grades
  for each row execute function public.grades_before_write();

-- ---------------------------------------------------------------------------
-- Grants. Start from nothing, as enrollments does.
-- ---------------------------------------------------------------------------

revoke all on public.grades from anon, authenticated, public;
grant all on public.grades to service_role;

grant select, delete on public.grades to authenticated;
-- No updated_by or updated_at: the trigger owns them.
-- TODO(security): any signed-in family member can write source = 'genesis'. Revisit when the
-- Genesis extension exists (say, only a trusted import path may set it).
grant insert (enrollment_id, period, percent, source) on public.grades to authenticated;
-- enrollment_id and period are granted only because the app saves with a PostgREST upsert
-- on the primary key, whose ON CONFLICT DO UPDATE sets every column it sends, the key
-- included (to the same value). Without the grant every upsert is refused. The trigger
-- refuses an actual change to either.
grant update (enrollment_id, period, percent, source) on public.grades to authenticated;

revoke all on function public.grades_before_write() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.grades enable row level security;

create policy "Family reads a child's grades"
  on public.grades for select to authenticated
  using (exists (select 1 from public.enrollments e
                 where e.id = grades.enrollment_id and private.can_access_child(e.child_id)));

create policy "Family adds a child's grades"
  on public.grades for insert to authenticated
  with check (exists (select 1 from public.enrollments e
                      where e.id = grades.enrollment_id and private.can_access_child(e.child_id)));

create policy "Family edits a child's grades"
  on public.grades for update to authenticated
  using (exists (select 1 from public.enrollments e
                 where e.id = grades.enrollment_id and private.can_access_child(e.child_id)))
  with check (exists (select 1 from public.enrollments e
                      where e.id = grades.enrollment_id and private.can_access_child(e.child_id)));

create policy "Family removes a child's grades"
  on public.grades for delete to authenticated
  using (exists (select 1 from public.enrollments e
                 where e.id = grades.enrollment_id and private.can_access_child(e.child_id)));

-- ---------------------------------------------------------------------------
-- save_enrollments, now refusing to remove a course with grades unless confirmed.
-- ---------------------------------------------------------------------------

-- Same as in 20261221000001 (see the comments there), plus p_confirmed_removes: the ids in
-- p_removes whose removal the parent confirmed knowing their grades go too. Removing any
-- other enrollment that has grades (a grade row, or a final typed from Genesis) refuses the
-- whole save. That stops a stale tab, which loaded before grades were entered elsewhere,
-- from deleting them. A new signature, so the old function is dropped, not replaced.
drop function public.save_enrollments(uuid, uuid[], jsonb, jsonb);

create function public.save_enrollments(
  p_child uuid,
  p_removes uuid[],
  p_upserts jsonb,
  p_moves jsonb default null,
  p_confirmed_removes uuid[] default '{}'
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

  -- A course with grades goes only when the parent said so ("Remove it and its grades?"):
  -- deleting it deletes its grades. The rows are locked first, so a grade saved from another
  -- tab meanwhile either lands before this check (and is seen) or waits until the save ends.
  -- "Has grades" is the same rule as gradedEnrollmentIds in src/lib/accounts/grades.ts.
  perform 1
  from public.enrollments
  where child_id = p_child
    and id = any(coalesce(p_removes, '{}'::uuid[]))
  for update;
  if exists (
    select 1
    from public.enrollments e
    where e.child_id = p_child
      and e.id = any(coalesce(p_removes, '{}'::uuid[]))
      and not (e.id = any(coalesce(p_confirmed_removes, '{}'::uuid[])))
      and (e.final_override is not null
           or exists (select 1 from public.grades g where g.enrollment_id = e.id))
  ) then
    -- The client matches this exact text (src/lib/accounts/enrollments.ts, GRADED_REFUSAL).
    raise exception 'This course has grades. Reload the plan.' using errcode = 'P0001';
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

revoke all on function public.save_enrollments(uuid, uuid[], jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.save_enrollments(uuid, uuid[], jsonb, jsonb, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Check: RLS is on, and no grant lets a row change owner or editor.
-- ---------------------------------------------------------------------------

-- TODO(test): also assert the grades_before_write trigger exists and that updated_at is not
-- granted for update on grades.
do $$
declare
  col text;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.grades'::regclass) then
    raise exception 'RLS is not enabled on public.grades';
  end if;

  foreach col in array array['child_id', 'course_id', 'updated_by'] loop
    if has_column_privilege('authenticated', 'public.enrollments', col, 'UPDATE') then
      raise exception 'authenticated can update enrollments.%', col;
    end if;
  end loop;

  foreach col in array array['updated_by'] loop
    if has_column_privilege('authenticated', 'public.grades', col, 'UPDATE') then
      raise exception 'authenticated can update grades.%', col;
    end if;
  end loop;
end;
$$;
