create table public.vacuum_jobs (
  id uuid primary key default gen_random_uuid(),
  stay_id uuid not null references public.apartment_stays on delete cascade,
  check_in date not null,
  confirmed_at timestamptz,
  unique (stay_id, check_in)
);

alter table public.vacuum_jobs enable row level security;
revoke all on public.vacuum_jobs from public, anon, authenticated;
grant select, insert, update on public.vacuum_jobs to service_role;
grant select on public.apartment_stays to service_role;

create function public.vacuum_check(p_user_id uuid)
returns jsonb
language plpgsql
security invoker set search_path = ''
as $$
declare
  local_today date := (now() at time zone 'Europe/Zurich')::date;
  next_stay public.apartment_stays%rowtype;
  job public.vacuum_jobs%rowtype;
begin
  select * into next_stay
  from public.apartment_stays
  where user_id = p_user_id and check_in >= local_today and check_in < local_today + 3
  order by check_in, id limit 1;

  if found then
    insert into public.vacuum_jobs (stay_id, check_in)
    values (next_stay.id, next_stay.check_in)
    on conflict (stay_id, check_in) do nothing;

    select * into job from public.vacuum_jobs
    where stay_id = next_stay.id and check_in = next_stay.check_in;
    if found and job.confirmed_at is null then
      return jsonb_build_object('clean', true, 'id', job.id);
    end if;
  end if;

  return jsonb_build_object('clean', false, 'id', null);
end;
$$;

create function public.vacuum_confirm(p_user_id uuid, p_job_id uuid)
returns boolean
language sql
security invoker set search_path = ''
as $$
  with confirmed as (
    update public.vacuum_jobs as job
    set confirmed_at = coalesce(job.confirmed_at, now())
    from public.apartment_stays as stay
    where job.id = p_job_id and stay.id = job.stay_id
      and stay.user_id = p_user_id and stay.check_in = job.check_in
    returning job.id
  )
  select exists(select 1 from confirmed);
$$;

revoke execute on function public.vacuum_check(uuid) from public, anon, authenticated;
revoke execute on function public.vacuum_confirm(uuid, uuid) from public, anon, authenticated;
grant execute on function public.vacuum_check(uuid) to service_role;
grant execute on function public.vacuum_confirm(uuid, uuid) to service_role;
