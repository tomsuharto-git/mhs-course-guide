-- Letter grades. The MHS report card shows letters only (A to F, no plus or minus), so a grade
-- is either a percentage or a letter, never both. The app never turns a letter into a
-- percentage. Access rules don't change: the table's policies already cover the new columns.

alter table public.grades
  alter column percent drop not null,
  add column letter text null check (letter in ('A', 'B', 'C', 'D', 'F')),
  add constraint grades_percent_or_letter check (num_nonnulls(percent, letter) = 1);

grant insert (letter), update (letter) on public.grades to authenticated;

alter table public.enrollments
  -- The final on the report card, when it's a letter. final_override holds a percentage.
  add column final_letter text null check (final_letter in ('A', 'B', 'C', 'D', 'F')),
  add constraint enrollments_one_final check (num_nonnulls(final_override, final_letter) <= 1);

grant update (final_letter) on public.enrollments to authenticated;

-- Same as in 20261222000001, except that a final typed as a letter counts as having grades.
-- Same signature, so its grants stay.
create or replace function public.save_enrollments(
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
           or e.final_letter is not null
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
