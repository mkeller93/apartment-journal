import { fetchCalendar, googleFeedUrl } from "./feed.mjs";

const url = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Zurich" });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
const settings = "calendar_sync_settings";
const publicColumns = "synced_at,last_error,last_summary";

type Calendar = { user_id: string; feed_url: string; revision: string };
async function database(resource: string, { method = "GET", body }: { method?: string; body?: unknown } = {}) {
  const response = await fetch(url + "/rest/v1/" + resource, {
    method,
    headers: {
      apikey: serviceKey!, Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error("Calendar database request failed");
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function sync(calendar: Calendar) {
  let entries;
  try {
    entries = await fetchCalendar(calendar.feed_url, today.format());
  } catch (error) {
    await database(settings + "?user_id=eq." + calendar.user_id + "&revision=eq." + calendar.revision, {
      method: "PATCH", body: { last_error: error instanceof Error ? error.message : "Calendar sync failed." },
    });
    return false;
  }
  await database("rpc/calendar_sync_apply", {
    method: "POST",
    body: { p_user_id: calendar.user_id, p_revision: calendar.revision, p_events: entries.events, p_skipped: entries.skipped },
  });
  return true;
}

function matchesToken(expected: string, actual: string) {
  if (expected.length !== actual.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ error: "Use POST." }, 405);
  if (!url || !anonKey || !serviceKey) return json({ error: "Calendar sync is unavailable." }, 503);
  try {
    const cronToken = request.headers.get("x-calendar-cron");
    if (cronToken) {
      const [expected] = await database("calendar_sync_cron_auth?select=token&limit=1");
      if (!expected || !matchesToken(expected.token, cronToken)) return json({ error: "Unauthorized." }, 401);
      const calendars: Calendar[] = await database(settings + "?select=user_id,feed_url,revision");
      const results = await Promise.allSettled(calendars.map(sync));
      const failed = results.filter(result => result.status === "rejected" || !result.value).length;
      return json({ checked: calendars.length, failed });
    }

    const authorization = request.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Sign in to manage calendar sync." }, 401);
    const session = await fetch(url + "/auth/v1/user", {
      headers: { apikey: anonKey, Authorization: authorization }, signal: AbortSignal.timeout(5000),
    });
    if (!session.ok) return json({ error: "Sign in to manage calendar sync." }, 401);
    const { id } = await session.json();
    const filter = settings + "?user_id=eq." + id;
    const input = await request.json().catch(() => null);
    if (input?.action === "save") {
      const feed_url = googleFeedUrl(input.feedUrl);
      if (!feed_url) return json({ error: "Paste the Secret address in iCal format from Google Calendar." }, 400);
      const calendar = { user_id: id, feed_url, revision: crypto.randomUUID() };
      await database(settings + "?on_conflict=user_id", {
        method: "POST", body: { ...calendar, synced_at: null, last_error: null, last_summary: null },
      });
      await sync(calendar);
    } else if (input?.action === "sync") {
      const [calendar] = await database(filter + "&select=user_id,feed_url,revision");
      if (!calendar) return json({ error: "Save a calendar link first." }, 400);
      await sync(calendar);
    } else if (input?.action === "disconnect") {
      await database(filter, { method: "DELETE" });
    } else if (input?.action !== "status") {
      return json({ error: "Unknown calendar action." }, 400);
    }
    const [status] = await database(filter + "&select=" + publicColumns);
    return json({ connected: Boolean(status), ...status });
  } catch {
    return json({ error: "Calendar sync is temporarily unavailable. Try again shortly." }, 503);
  }
});
