# Apartment journal

Import HomePod temperature and humidity readings, see climate trends by room, and track apartment stays to compare rent with the estimated cost of booking elsewhere.

## Deploy to Supabase

Use Node.js 22 or newer, a Supabase project you control, and the Supabase CLI. In Supabase Authentication, create your email/password user and turn off new user sign-ups if this is a private app. The tables use row-level security so each user sees their own apartment data.

```powershell
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
supabase functions deploy climate
node build.mjs https://YOUR_PROJECT_REF.supabase.co sb_publishable_YOUR_KEY
```

The build uses the project URL and **publishable** key from the Supabase dashboard. It produces `dist/index.html` and the page module for the dashboard function.

- To serve the dashboard from Supabase itself, configure a Supabase custom domain, run `supabase functions deploy dashboard`, and open `https://YOUR_CUSTOM_DOMAIN/functions/v1/dashboard`. Open the custom domain URL in your browser even if the build uses the default project URL for requests.
- With the default `supabase.co` domain, publish `dist/index.html` to a static web host or open it through a local HTTP server. Supabase still runs the database, authentication and upload endpoint.

The app uses `#/sign-in` and the protected routes `#/dashboard`, `#/climate`, `#/stays`, `#/car`, and `#/settings`. Existing `#/ledger` links redirect to Apartment stays, and `#/import` links redirect to Settings. Opening a protected link while signed out takes you to sign-in and then back to the requested view. Supabase validates the session, and database policies enforce ownership for journal data.

See the [Supabase deployment guide](https://supabase.com/docs/guides/functions/deploy) and the [HTML serving restrictions](https://supabase.com/docs/guides/functions/limits).

## Publish the React frontend on GitHub Pages

The frontend uses React and Bootstrap with pinned browser imports. The public Pages site serves the root `index.html` from `main`.

To update the site, run the build command above with the Supabase project URL and browser publishable key. Copy `dist/index.html` to the repository root as `index.html`, then commit the build alongside your changes. GitHub Pages publishes the updated file automatically.

The frontend uses hash routes, so links such as `#/import` work under the repository's Pages path. Supabase continues to handle accounts, journal data, and CSV imports.


## Compare apartment costs

Under **Apartment stays**, log each stay using its check-in and check-out dates. The check-out day is excluded, and stays spanning months are split by night. The estimate starts at CHF 250 per night in June–October and CHF 350 in November–May. **Settings** lets you change both rates and the CHF 2,000 monthly apartment cost. Saved rates apply to every month in the comparison.

The annual chart shows estimated booking cost as a percentage of rent for all 12 months. At 100% the costs are equal. Above 100%, the apartment cost less than the estimated alternative. Select a month to see the costs and stays for that month.

## Estimate charging costs

**Car expenses** estimates charging for the Škoda Enyaq using one outbound drive on check-in and one return drive on check-out for each saved stay. The expense is assigned to each drive's month, including returns across a month or year boundary. The default [Samstagern–Klosters Platz route](https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=47.19155%2C8.68597%3B46.86936%2C9.88076) is 111.9 km one way.

In **Settings → EV charging assumptions**, edit the distance, the June–October and November–May consumption rates, and the electricity price. The defaults are 19 and 23 kWh per 100 km and CHF 0.30/kWh. Costs are estimated from distance × consumption ÷ 100 × price and recalculate when settings or stays change.

## Import your first CSV

Sign in, open **Settings → HomePod CSV**, and choose **Import readings**. The simplest format is:

```csv
timestamp,temperature,humidity,room
2026-12-09T08:00:00+01:00,20.4,55.2,Living room
2026-12-09T09:00:00+01:00,20.1,48.5,Living room
```

Use Celsius and relative humidity from 0 to 100. The timestamp must include its timezone offset or `Z`. The room column is optional and defaults to **Apartment**. The importer accepts comma, semicolon and tab delimiters, quoted fields, UTF-8 BOM, decimal commas, and common German headers such as `Zeitstempel;Temperatur;Luftfeuchtigkeit;Raum`. With a comma delimiter, put values containing decimal commas in quotes.

Imports allow up to 2,000 data rows and 512 KB per request. A repeated room and timestamp is skipped if already stored. Rows are validated before any are written. If a historical upload does not appear in the default 30-day view, choose **All readings**.

New readings include hourly outdoor temperature and relative humidity for Klosters Platz when [Open-Meteo](https://open-meteo.com/) has matching data. The importer uses UTC hours to match the time of measurement. Outdoor conditions are model estimates. If the weather service is unavailable, the sensor readings are still saved. Previously stored readings are kept as imported.

## Log ventilation with Apple Shortcuts

Create a Shortcut named **Log ventilation**. Add **Get Contents of URL**, paste the ventilation URL from Settings, and set the method to `POST`. Add the `x-upload-key` header using your existing HomePod upload key. Leave the JSON body empty. Run it when you open the windows and check the **Ventilation log** in Climate. The response contains `aired_at` and a `message` you can use in an optional **Show Notification** action.

## Connect your existing Apple Shortcut

1. Open **Settings → HomePod CSV → Connect Apple Shortcuts** and generate an upload key. Keep this key private. You can revoke or replace it from the dashboard.
2. Keep your existing CSV action. If necessary, format its timestamp using the custom Shortcuts date format `yyyy-MM-dd'T'HH:mm:ssXXX`.
3. Add **Get Contents of URL** with the upload URL shown in the dashboard. Choose **POST**, add the `x-upload-key` header, and use the CSV file as the raw **File** request body. Set `Content-Type` to `text/csv`.
4. Read the JSON response as a dictionary. If `remind` is true, pass `message` to **Show Notification**. For hands-free uploads, run the Shortcut from a personal automation at your preferred times if your device can read the HomePod sensors then.

The humidity notification checks the newest reading per room **in that upload**. It triggers when a newly stored reading from the last two hours is above 50% indoor humidity and Klosters outdoor air is clearly drier. The app compares water vapour pressure estimated from temperature and relative humidity, using a 1 hPa margin. Missing weather and repeat uploads do not trigger an airing notification. The dashboard shows the same advice and offers a daily calendar reminder to check it.

The humidity and temperature charts show indoor readings as solid lines and the matching outdoor estimates as dashed lines. Gaps are left where a reading has no outdoor weather.

The 50% flag is based on Swiss FOPH heating-season guidance. The percentage shown on the dashboard counts samples and does not estimate elapsed time at high humidity. A HomePod measures room air, so mould or damp building materials need a separate assessment. [Swiss FOPH guidance](https://www.bag.admin.ch/de/korrektes-lueften-und-heizen)
