import { parseReadings } from "./csv.mjs";
import { addKlostersWeather } from "./weather.mjs";
import { ventilationAdvice } from "./ventilation.mjs";

const url = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-upload-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
const service = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

async function vacuum(request: Request, userId: string, action: string) {
  const confirm = action === "confirm";
  const input = confirm ? await request.json().catch(() => null) : null;
  if (confirm && (typeof input?.id !== "string" || !uuid.test(input.id))) {
    return json({ error: "Send the cleaning job ID as a JSON field named id." }, 400);
  }
  const rpc = confirm ? "vacuum_confirm" : "vacuum_check";
  const parameters = confirm ? { p_user_id: userId, p_job_id: input.id } : { p_user_id: userId };
  const result = await fetch(`${url}/rest/v1/rpc/${rpc}`, {
    method: "POST",
    headers: { ...service, "Content-Type": "application/json" },
    body: JSON.stringify(parameters),
  });
  if (!result.ok) throw Error(`Vacuum request failed with HTTP ${result.status}.`);
  const data = await result.json();
  if (!confirm) return json(data);
  return data === true ? json({ confirmed: true, id: input.id }) : json({ error: "Cleaning job not found." }, 404);
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ error: "Use POST." }, 405);

  const path = new URL(request.url).pathname;
  const isVentilation = path.endsWith("/climate/ventilation");
  const vacuumAction = /\/climate\/vacuum\/(check|confirm)$/.exec(path)?.[1];
  try {
    let userId;
    const uploadKey = request.headers.get("x-upload-key");
    if (uploadKey !== null) {
      if (!/^[a-f0-9]{64}$/.test(uploadKey)) return json({ error: "Invalid upload key." }, 401);
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uploadKey));
      const digest = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
      const lookup = await fetch(`${url}/rest/v1/upload_keys?select=user_id&digest=eq.${digest}`, { headers: service });
      if (!lookup.ok) throw Error("Upload key lookup failed.");
      userId = (await lookup.json())[0]?.user_id;
    } else {
      const authorization = request.headers.get("Authorization");
      if (authorization) {
        const session = await fetch(`${url}/auth/v1/user`, { headers: { apikey: serviceKey, Authorization: authorization } });
        if (session.ok) userId = (await session.json()).id;
      }
    }
    if (!userId) return json({ error: "Sign in or provide a valid upload key." }, 401);
    if (vacuumAction) return await vacuum(request, userId, vacuumAction);

    if (isVentilation) {
      const logged = await fetch(`${url}/rest/v1/ventilation_events?select=aired_at`, {
        method: "POST",
        headers: { ...service, "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify({ user_id: userId }),
      });
      if (!logged.ok) throw Error(`Ventilation insert failed with HTTP ${logged.status}.`);
      const [{ aired_at }] = await logged.json();
      return json({ aired_at, message: "Ventilation logged." }, 201);
    }

    const reader = request.body?.getReader();
    if (!reader) return json({ error: "Send the CSV as the request body." }, 400);
    const decoder = new TextDecoder();
    let input = "", size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 512000) {
        await reader.cancel();
        return json({ error: "The CSV exceeds 512 KB." }, 413);
      }
      input += decoder.decode(value, { stream: true });
    }
    input += decoder.decode();
    let readings;
    try {
      readings = parseReadings(input);
    } catch (error) {
      return json({ error: (error as Error).message }, 400);
    }
    const enriched = await addKlostersWeather(readings);
    const inserted = await fetch(`${url}/rest/v1/readings?on_conflict=user_id,room,measured_at`, {
      method: "POST",
      headers: { ...service, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify(enriched.map(reading => ({ ...reading, user_id: userId }))),
    });
    if (!inserted.ok) throw Error(`Reading insert failed with HTTP ${inserted.status}.`);

    const added = await inserted.json();
    const latestByRoom = new Map<string, typeof readings[number]>();
    for (const reading of readings) {
      const previous = latestByRoom.get(reading.room);
      if (!previous || previous.measured_at < reading.measured_at) latestByRoom.set(reading.room, reading);
    }
    const messages: string[] = [];
    for (const reading of added) {
      if (new Date(reading.measured_at).toISOString() !== latestByRoom.get(reading.room)?.measured_at) continue;
      const advice = ventilationAdvice(reading);
      if (advice.remind) messages.push(`${reading.room} is at ${reading.humidity}% humidity. ${advice.message}`);
    }
    return json({
      received: readings.length,
      added: added.length,
      duplicates: readings.length - added.length,
      weather_added: added.filter((reading: { outdoor_temperature: number | null }) => reading.outdoor_temperature !== null).length,
      remind: messages.length > 0,
      message: messages.join("\n"),
    });
  } catch (error) {
    console.error(error);
    if (vacuumAction) return json({ error: "Could not process the cleaning job. Please retry." }, 503);
    return json({ error: isVentilation ? "Could not log ventilation. Please retry." : "Could not save readings. Please retry." }, 503);
  }
});
