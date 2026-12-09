create table public.ventilation_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  aired_at timestamptz not null default now()
);

create index ventilation_events_history on public.ventilation_events (user_id, aired_at desc, id);
alter table public.ventilation_events enable row level security;
create policy own_ventilation_events on public.ventilation_events for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.ventilation_events from anon, authenticated;
grant select on public.ventilation_events to authenticated;
grant select, insert on public.ventilation_events to service_role;
