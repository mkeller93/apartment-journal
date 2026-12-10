create table public.trip_preferences (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  favourite_meals text[] not null default '{}'
    check (cardinality(favourite_meals) <= 30 and array_position(favourite_meals, null) is null
      and length(array_to_string(favourite_meals, '')) <= 3000)
);

alter table public.trip_preferences enable row level security;
create policy own_trip_preferences on public.trip_preferences for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.trip_preferences from anon, authenticated;
grant select, insert, update on public.trip_preferences to authenticated;
