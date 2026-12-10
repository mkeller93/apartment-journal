alter table public.vacuum_jobs rename column check_in to stay_date;

alter table public.vacuum_jobs
  add column phase text not null default 'before' check (phase in ('before', 'after')),
  drop constraint vacuum_jobs_stay_id_check_in_key,
  add unique (stay_id, phase, stay_date);

create or replace function public.vacuum_check(p_user_id uuid)
returns jsonb
language plpgsql
security invoker set search_path = ''
as $$
declare
  local_today date := (now() at time zone 'Europe/Zurich')::date;
  candidate record;
  job public.vacuum_jobs%rowtype;
begin
  for candidate in
    with next_stay as (
      select id, check_in from public.apartment_stays
      where user_id = p_user_id and check_in >= local_today and check_in < local_today + 3
      order by check_in, id limit 1
    ),
    latest_started as (
      select id, check_out from public.apartment_stays
      where user_id = p_user_id and check_in <= local_today
      order by check_in desc, id limit 1
    )
    select id, check_in as stay_date, 'before' as phase, 1 as priority from next_stay
    union all
    select id, check_out, 'after', 2 from latest_started where check_out < local_today - 2
    order by priority
  loop
    insert into public.vacuum_jobs (stay_id, phase, stay_date)
    values (candidate.id, candidate.phase, candidate.stay_date)
    on conflict (stay_id, phase, stay_date) do nothing;

    select * into job from public.vacuum_jobs
    where stay_id = candidate.id and phase = candidate.phase and stay_date = candidate.stay_date;
    if found and job.confirmed_at is null then
      return jsonb_build_object('clean', true, 'id', job.id, 'phase', job.phase);
    end if;
  end loop;

  return jsonb_build_object('clean', false, 'id', null);
end;
$$;

create or replace function public.vacuum_confirm(p_user_id uuid, p_job_id uuid)
returns boolean
language sql
security invoker set search_path = ''
as $$
  with confirmed as (
    update public.vacuum_jobs as job
    set confirmed_at = coalesce(job.confirmed_at, now())
    from public.apartment_stays as stay
    where job.id = p_job_id and stay.id = job.stay_id and stay.user_id = p_user_id
      and job.stay_date = case job.phase when 'before' then stay.check_in else stay.check_out end
    returning job.id
  )
  select exists(select 1 from confirmed);
$$;
