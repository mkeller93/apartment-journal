create extension if not exists btree_gist with schema extensions;

create table public.apartment_stays (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  check_in date not null,
  check_out date not null,
  adults smallint not null default 2 check (adults between 1 and 16),
  hotel_quotes integer[] not null default '{}'
    check (cardinality(hotel_quotes) <= 20 and array_position(hotel_quotes, null) is null and 0 < all(hotel_quotes)),
  airbnb_quotes integer[] not null default '{}'
    check (cardinality(airbnb_quotes) <= 20 and array_position(airbnb_quotes, null) is null and 0 < all(airbnb_quotes)),
  check (check_in < check_out),
  constraint apartment_stays_no_overlap exclude using gist
    (user_id with =, daterange(check_in, check_out, '[)') with &&)
);

create index apartment_stays_history on public.apartment_stays (user_id, check_in desc, id);

alter table public.apartment_stays enable row level security;
create policy own_apartment_stays on public.apartment_stays for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.apartment_stays from anon, authenticated;
grant select, insert, update, delete on public.apartment_stays to authenticated;
