import ICAL from "npm:ical.js@2.2.1";

export function googleFeedUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    const path = /^\/calendar\/ical\/[^/]+\/private-[a-z0-9_-]+\/basic\.ics$/i;
    return url.origin === "https://calendar.google.com" && !url.username && !url.password &&
      !url.search && !url.hash && path.test(url.pathname) ? url.href : null;
  } catch {
    return null;
  }
}

async function readFeed(response) {
  const reader = response.body?.getReader();
  if (!reader) throw Error("The calendar feed was empty.");
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 2 * 1024 * 1024) {
      await reader.cancel();
      throw Error("The calendar feed is larger than 2 MB.");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export async function calendarEntries(text, today) {
  const root = new ICAL.Component(ICAL.parse(text));
  if (root.name !== "vcalendar") throw Error("Invalid calendar");
  const horizon = new Date(today + "T00:00:00Z");
  horizon.setUTCFullYear(horizon.getUTCFullYear() + 1);
  const lastRecurringDay = horizon.toISOString().slice(0, 10);
  const components = root.getAllSubcomponents("vevent");
  const exceptions = new Map();
  const entries = new Map();
  let skipped = 0;
  for (const component of components) {
    if (!component.hasProperty("recurrence-id")) continue;
    const uid = component.getFirstPropertyValue("uid");
    if (!exceptions.has(uid)) exceptions.set(uid, []);
    exceptions.get(uid).push(component);
  }
  function append(uid, occurrence, details) {
    if (details.item.component.getFirstPropertyValue("status") === "CANCELLED") return;
    if (!details.startDate?.isDate || !details.endDate?.isDate) { skipped++; return; }
    const check_in = details.startDate.toString();
    const check_out = details.endDate.toString();
    if (check_out <= today) return;
    if (!uid || check_out <= check_in) { skipped++; return; }
    entries.set(JSON.stringify([uid, occurrence]), { check_in, check_out });
    if (entries.size > 1000) throw Error("Too many upcoming events");
  }
  for (const component of components) {
    if (component.hasProperty("recurrence-id") || component.getFirstPropertyValue("status") === "CANCELLED") continue;
    const uid = component.getFirstPropertyValue("uid");
    const event = new ICAL.Event(component, { exceptions: exceptions.get(uid) ?? [] });
    if (!event.isRecurring()) {
      append(uid, null, { startDate: event.startDate, endDate: event.endDate, item: event });
      continue;
    }
    if (!event.startDate?.isDate) { skipped++; continue; }
    const iterator = event.iterator();
    for (let index = 0; index < 20000; index++) {
      const occurrence = iterator.next();
      if (!occurrence || occurrence.toString() > lastRecurringDay) break;
      append(uid, occurrence.toString(), event.getOccurrenceDetails(occurrence));
      if (index === 19999) throw Error("Too many recurring events");
    }
  }

  const encoder = new TextEncoder();
  const events = await Promise.all([...entries].map(async ([key, dates]) => {
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(key)));
    const event_id = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    return { event_id, ...dates };
  }));
  return { events, skipped };
}

export async function fetchCalendar(value, today) {
  const url = googleFeedUrl(value);
  if (!url) throw Error("Use the Secret address in iCal format from Google Calendar.");
  let response;
  try {
    response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10000) });
  } catch {
    throw Error("Google Calendar could not be reached. Check the secret iCal link.");
  }
  if (!response.ok) throw Error("Google Calendar rejected the link. Copy the current secret iCal address.");
  try {
    const text = await readFeed(response);
    return await calendarEntries(text.trim(), today);
  } catch {
    throw Error("The feed could not be read as a Google Calendar iCal file.");
  }
}
