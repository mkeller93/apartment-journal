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

The app uses `#/sign-in` and the protected routes `#/dashboard`, `#/climate`, `#/trip`, `#/stays`, `#/car`, and `#/settings`. Existing `#/ledger` links redirect to Apartment stays, and `#/import` links redirect to Settings. Opening a protected link while signed out takes you to sign-in and then back to the requested view. Supabase validates the session, and database policies enforce ownership for journal data.

See the [Supabase deployment guide](https://supabase.com/docs/guides/functions/deploy) and the [HTML serving restrictions](https://supabase.com/docs/guides/functions/limits).

## Publish the React frontend on GitHub Pages

The frontend uses React and Bootstrap with pinned browser imports. The public Pages site serves the root `index.html` from `main`.

To update the site, run the build command above with the Supabase project URL and browser publishable key. Copy `dist/index.html` to the repository root as `index.html`, then commit the build alongside your changes. GitHub Pages publishes the updated file automatically.

The frontend uses hash routes, so links such as `#/import` work under the repository's Pages path. Supabase continues to handle accounts, journal data, and CSV imports.


## Compare apartment costs

Under **Apartment stays**, log each stay using its check-in and check-out dates. The check-out day is excluded, and stays spanning months are split by night. The estimate starts at CHF 250 per night in June–October and CHF 350 in November–May. **Settings** lets you change both rates and the CHF 2,000 monthly apartment cost. Saved rates apply to every month in the comparison.

The annual chart shows estimated booking cost as a percentage of rent for all 12 months. At 100% the costs are equal. Above 100%, the apartment cost less than the estimated alternative. Select a month to see the costs and stays for that month.

## Sync stays from Google Calendar

Create a private Google Calendar for Klosters stays. Enter each trip as an all-day event and select the nights you stay. For example, select Friday and Saturday for a Friday arrival and Sunday departure. In Google Calendar's settings for that calendar, open **Integrate calendar** and copy **Secret address in iCal format**. Paste it into **Apartment Journal → Settings → Google Calendar sync** and choose **Save link and sync**.

Supabase Cron checks connected calendars every 15 minutes. The app also offers **Sync now**. It imports all-day stays that have not ended and updates future stays when the same event changes. Matching manually entered dates are preserved. Overlapping entries and timed events are skipped. Recurring events are checked up to one year ahead. Remove cancelled events in Google Calendar and then remove their entries from the journal. Disconnecting removes the saved link and preserves existing stays.

## Plan an upcoming trip

**Upcoming trip** uses your next saved stay and shows up to three days of Klosters weather from check-in, when available within Open-Meteo’s 16-day forecast window. Save meal ideas in **Settings → Favourite meals**.

To enable in-app GPT meal plans and shopping lists, deploy `supabase functions deploy trip-menu` and set `OPENAI_API_KEY` and `OPENAI_MENU_USER_ID` under **Supabase → Edge Functions → Secrets**. The user ID is the allowed account’s UUID in **Authentication → Users**. The function sends the number of days and people and saved favourite meals to OpenAI. Dates and account identifiers stay in Supabase.

## Estimate charging costs

**Car expenses** estimates charging for the Škoda Enyaq using one outbound drive on check-in and one return drive on check-out for each saved stay. The expense is assigned to each drive's month, including returns across a month or year boundary. The default [Samstagern–Klosters Platz route](https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=47.19155%2C8.68597%3B46.86936%2C9.88076) is 111.9 km one way.

In **Settings → EV charging assumptions**, edit the distance, the June–October and November–May consumption rates, and the electricity price. The defaults are 19 and 23 kWh per 100 km and CHF 0.30/kWh. Costs are estimated from distance × consumption ÷ 100 × price and recalculate when settings or stays change.

## HomePod CSV format

Use this format for the CSV generated by your HomePod Shortcut:

```csv
timestamp,temperature,humidity,room
2026-12-09T08:00:00+01:00,20.4,55.2,Living room
2026-12-09T09:00:00+01:00,20.1,48.5,Living room
```

Use Celsius and relative humidity from 0 to 100. The timestamp must include its timezone offset or `Z`. The room column is optional and defaults to **Apartment**. The importer accepts comma, semicolon and tab delimiters, quoted fields, UTF-8 BOM, decimal commas, and common German headers such as `Zeitstempel;Temperatur;Luftfeuchtigkeit;Raum`. With a comma delimiter, put values containing decimal commas in quotes.

Imports allow up to 2,000 data rows and 512 KB per request. A repeated room and timestamp is skipped if already stored. Rows are validated before any are written. If a historical upload does not appear in the default 30-day view, choose **All readings**.

New readings include hourly outdoor temperature and relative humidity for Klosters Platz when [Open-Meteo](https://open-meteo.com/) has matching data. The importer uses each sensor timestamp's UTC hour, so historical uploads match the time of measurement. The climate view shows these model estimates beside indoor readings. If the weather service is unavailable, the sensor readings are still saved. Previously stored readings are kept as imported.

## Apple Shortcuts

Find the URLs and the shared upload key under **Settings → Apple Shortcuts**. If you replace the key, update it in every connected Shortcut.

### Vacuum before and after stays

1. POST to the **Vacuum check URL** with the `x-upload-key` header and an empty body. A before-stay job is due when the next check-in is today, tomorrow, or the day after. An after-stay job is due when the most recently started stay checked out more than two calendar days ago, in Zurich time. If both are due, the before-stay job comes first.
2. If the response has `clean: true`, save the returned `id` and run your vacuum Shortcut. The `phase` field is `before` or `after`. If `clean` is false, stop.
3. After cleaning succeeds, POST to the **Vacuum confirm URL** with the same header and a JSON body containing the saved ID, such as `{"id":"the returned UUID"}`. The response has `confirmed: true`. Repeated confirmations are safe. Before- and after-stay jobs use separate IDs.

### Log ventilation

Create a Shortcut named **Log ventilation**. Add **Get Contents of URL**, paste the ventilation URL, and set the method to `POST`. Add the shared `x-upload-key` header and leave the JSON body empty. Run it when you open the windows and check the **Ventilation log** in Climate. The response contains `aired_at` and a `message` you can use in an optional **Show Notification** action.

### Upload HomePod readings

1. Copy the HomePod upload URL and use the shared upload key.
2. Keep your existing CSV action. If necessary, format its timestamp using the custom Shortcuts date format `yyyy-MM-dd'T'HH:mm:ssXXX`.
3. Add **Get Contents of URL** with the upload URL shown in the dashboard. Choose **POST**, add the `x-upload-key` header, and use the CSV file as the raw **File** request body. Set `Content-Type` to `text/csv`.
4. Read the JSON response as a dictionary. If `remind` is true, pass `message` to **Show Notification**. For hands-free uploads, run the Shortcut from a personal automation at your preferred times if your device can read the HomePod sensors then.

The humidity notification checks the newest reading per room **in that upload**. It triggers when a newly stored reading from the last two hours is above 50% indoor humidity and Klosters outdoor air is clearly drier. The app compares water vapour pressure estimated from temperature and relative humidity, using a 1 hPa margin. Missing weather and repeat uploads do not trigger an airing notification. The Climate page shows the same advice.

The humidity and temperature charts show indoor readings as solid lines and the matching outdoor estimates as dashed lines. Gaps are left where a reading has no outdoor weather.

The 50% flag is based on Swiss FOPH heating-season guidance. The percentage shown on the dashboard counts samples and does not estimate elapsed time at high humidity. A HomePod measures room air, so mould or damp building materials need a separate assessment. [Swiss FOPH guidance](https://www.bag.admin.ch/de/korrektes-lueften-und-heizen)
