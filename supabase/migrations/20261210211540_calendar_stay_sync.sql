alter table public.apartment_stays
  add column calendar_event_id text,
  add unique (user_id, calendar_event_id);

create table public.calendar_sync_settings (
  user_id uuid primary key references auth.users on delete cascade,
  feed_url text not null,
  revision uuid not null default gen_random_uuid(),
  synced_at timestamptz,
  last_error text,
  last_summary jsonb
);

create table public.calendar_sync_cron_auth (
  singleton boolean primary key default true check (singleton),
  token text not null
);
insert into public.calendar_sync_cron_auth(token) values (gen_random_uuid()::text || gen_random_uuid()::text);

alter table public.calendar_sync_settings enable row level security;
alter table public.calendar_sync_cron_auth enable row level security;
revoke all on public.calendar_sync_settings, public.calendar_sync_cron_auth from public, anon, authenticated;
grant select, insert, update, delete on public.calendar_sync_settings to service_role;
grant select on public.calendar_sync_cron_auth to service_role;
grant select, insert, update on public.apartment_stays to service_role;

create function public.calendar_sync_apply(p_user_id uuid, p_revision uuid, p_events jsonb, p_skipped integer)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  event record;
  existing public.apartment_stays%rowtype;
  local_today date := (now() at time zone 'Europe/Zurich')::date;
  added integer := 0;
  changed integer := 0;
  skipped integer := p_skipped;
  summary jsonb;
begin
  perform 1 from public.calendar_sync_settings
    where user_id = p_user_id and revision = p_revision for update;
  if not found then return null; end if;

  for event in select * from jsonb_to_recordset(p_events)
    as e(event_id text, check_in date, check_out date) order by check_in, check_out
  loop
    if event.check_out <= local_today then continue; end if;
    select * into existing from public.apartment_stays
      where user_id = p_user_id and calendar_event_id = event.event_id;
    if found then
      if existing.check_in = event.check_in and existing.check_out = event.check_out then continue; end if;
      if existing.check_in <= local_today then
        skipped := skipped + 1;
        continue;
      end if;
      begin
        update public.apartment_stays set check_in = event.check_in, check_out = event.check_out where id = existing.id;
        changed := changed + 1;
      exception when exclusion_violation then
        skipped := skipped + 1;
      end;
      continue;
    end if;
    if exists (select 1 from public.apartment_stays
      where user_id = p_user_id and check_in = event.check_in and check_out = event.check_out) then
      continue;
    end if;
    begin
      insert into public.apartment_stays(user_id, check_in, check_out, calendar_event_id)
        values (p_user_id, event.check_in, event.check_out, event.event_id);
      added := added + 1;
    exception when exclusion_violation then
      skipped := skipped + 1;
    end;
  end loop;

  summary := jsonb_build_object('added', added, 'updated', changed, 'skipped', skipped);
  update public.calendar_sync_settings set synced_at = now(), last_error = null, last_summary = summary
    where user_id = p_user_id;
  return summary;
end;
$$;

revoke execute on function public.calendar_sync_apply(uuid, uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.calendar_sync_apply(uuid, uuid, jsonb, integer) to service_role;
