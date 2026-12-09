alter table public.apartment_stays
  drop column adults,
  drop column hotel_quotes,
  drop column airbnb_quotes;

create table public.apartment_pricing (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  monthly_rent integer not null default 200000 check (monthly_rent > 0),
  summer_rate integer not null default 25000 check (summer_rate > 0),
  winter_rate integer not null default 35000 check (winter_rate > 0)
);

alter table public.apartment_pricing enable row level security;
create policy own_apartment_pricing on public.apartment_pricing for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.apartment_pricing from anon, authenticated;
grant select, insert, update on public.apartment_pricing to authenticated;
