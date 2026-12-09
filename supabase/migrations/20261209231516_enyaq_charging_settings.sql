alter table public.apartment_pricing
  add column ev_distance_km numeric(7,2) not null default 111.90 check (ev_distance_km between 0.01 and 10000),
  add column ev_summer_kwh_per_100km numeric(5,2) not null default 19.00 check (ev_summer_kwh_per_100km between 0.01 and 999.99),
  add column ev_winter_kwh_per_100km numeric(5,2) not null default 23.00 check (ev_winter_kwh_per_100km between 0.01 and 999.99),
  add column ev_chf_per_kwh numeric(6,4) not null default 0.3000 check (ev_chf_per_kwh between 0 and 99.9999);
