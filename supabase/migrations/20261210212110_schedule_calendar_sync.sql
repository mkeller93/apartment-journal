create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'apartment-calendar-sync',
  '*/15 * * * *',
  $job$
  select net.http_post(
    url := 'https://uvnphokvugpiivqouchj.supabase.co/functions/v1/calendar-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-calendar-cron', auth.token),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  from public.calendar_sync_cron_auth as auth
  where auth.singleton and exists (select 1 from public.calendar_sync_settings);
  $job$
);
