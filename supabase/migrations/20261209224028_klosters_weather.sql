alter table public.readings
  add column outdoor_temperature numeric(5,2) check (outdoor_temperature between -100 and 100),
  add column outdoor_humidity numeric(5,2) check (outdoor_humidity between 0 and 100),
  add constraint readings_outdoor_weather_pair
    check ((outdoor_temperature is null) = (outdoor_humidity is null));
