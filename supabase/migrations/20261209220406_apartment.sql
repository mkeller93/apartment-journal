create table public.readings (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  room text not null check (length(room) between 1 and 100),
  measured_at timestamptz not null,
  temperature numeric(6,2) not null check (temperature between -40 and 85),
  humidity numeric(5,2) not null check (humidity between 0 and 100),
  primary key (user_id, room, measured_at)
);
create index readings_history on public.readings (user_id, measured_at desc, room);

create table public.ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day date not null,
  kind text not null check (kind in ('income', 'expense')),
  description text not null check (length(description) between 1 and 200),
  cents integer not null check (cents > 0)
);
create index ledger_history on public.ledger (user_id, day desc, id);

create table public.upload_keys (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  digest text unique not null check (digest ~ '^[a-f0-9]{64}$')
);

alter table public.readings enable row level security;
alter table public.ledger enable row level security;
alter table public.upload_keys enable row level security;
create policy own_readings on public.readings for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy own_ledger on public.ledger for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy own_key on public.upload_keys for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.readings, public.ledger, public.upload_keys from anon, authenticated;
grant select, insert, update on public.readings to authenticated;
grant select, insert, delete on public.ledger to authenticated;
grant select, insert, update, delete on public.upload_keys to authenticated;
grant select on public.upload_keys to service_role;
grant select, insert on public.readings to service_role;

create function public.reading_rooms() returns setof text
language sql stable security invoker set search_path = ''
as $$
  select distinct room from public.readings where user_id = (select auth.uid()) order by room;
$$;
revoke all on function public.reading_rooms() from public;
grant execute on function public.reading_rooms() to authenticated;
