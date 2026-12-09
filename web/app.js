import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "https://esm.sh/react-dom@19.2.3/client?external=react";
import htm from "https://cdn.jsdelivr.net/npm/htm@3.1.1/+esm";
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm";
import { ventilationAdvice } from "../supabase/functions/climate/ventilation.mjs";

const html = htm.bind(React.createElement);
const { url, publishableKey } = window.apartmentConfig;
const db = createClient(url, publishableKey);
const uploadUrl = url + "/functions/v1/climate";
const zone = "Europe/Zurich";
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format();
const dateTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: zone });
const chartDateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit",
  timeZoneName: "short", timeZone: zone,
});
const axisDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: zone });
const axisTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: zone });
const axisDay = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: zone });
const chf = new Intl.NumberFormat("en-CH", { style: "currency", currency: "CHF" });
const routes = new Map([
  ["dashboard", ["Overview", "Indoor climate and stay costs for your holiday apartment."]],
  ["climate", ["Indoor climate", "Review temperature and humidity by room."]],
  ["stays", ["Apartment stays", "Log stays and compare the annual cost of booking elsewhere."]],
  ["settings", ["Settings", "Manage stay comparison rates, HomePod imports, and Apple Shortcuts."]],
]);

function check({ data, error }) {
  if (error) throw Error(error.message);
  return data;
}

async function pages(makeQuery, signal) {
  const all = [];
  for (let start = 0; ; start += 500) {
    const rows = check(await makeQuery().range(start, start + 499).abortSignal(signal));
    all.push(...rows);
    if (rows.length < 500) return all;
  }
}

const chartLeft = 38;
const chartRight = 12;

function plot(canvas, readings, field, target) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height || !readings.length) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  const points = [...readings].reverse().map(row => {
    const outdoor = row["outdoor_" + field];
    return { time: Date.parse(row.measured_at), indoor: Number(row[field]), outdoor: outdoor == null ? null : Number(outdoor) };
  });
  const values = points.flatMap(({ indoor, outdoor }) => outdoor === null ? [indoor] : [indoor, outdoor]);
  if (target !== undefined) values.push(target);
  const low = Math.floor(values.reduce((a, b) => Math.min(a, b)) - 1);
  const high = Math.ceil(values.reduce((a, b) => Math.max(a, b)) + 1);
  const first = points[0].time, last = points.at(-1).time;
  const left = chartLeft, right = width - chartRight, top = 10, bottom = height - 26;
  const x = time => first === last ? (left + right) / 2 : left + (time - first) / (last - first) * (right - left);
  const y = value => bottom - (value - low) / (high - low) * (bottom - top);
  ctx.font = "12px system-ui";
  ctx.fillStyle = "#4c6056";
  ctx.strokeStyle = "#dee7df";
  for (let i = 0; i <= 4; i++) {
    const value = low + (high - low) * i / 4;
    ctx.beginPath(); ctx.moveTo(left, y(value)); ctx.lineTo(right, y(value)); ctx.stroke();
    ctx.fillText(Number(value.toFixed(1)), 0, y(value) + 4);
  }
  const axis = axisDay.format(first) === axisDay.format(last) ? axisTime : axisDate;
  ctx.fillText(axis.format(first), left, height - 5);
  if (last !== first) {
    const label = axis.format(last);
    ctx.fillText(label, right - ctx.measureText(label).width, height - 5);
  }
  if (target !== undefined) {
    ctx.strokeStyle = "#a26624";
    ctx.setLineDash([2, 4]);
    ctx.beginPath(); ctx.moveTo(left, y(target)); ctx.lineTo(right, y(target)); ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const [series, color, dash] of [["indoor", "#21604f", []], ["outdoor", "#286ba4", [6, 4]]]) {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(dash);
    ctx.beginPath();
    let previousTime;
    for (const point of points) {
      const value = point[series];
      if (value === null) {
        previousTime = undefined;
        continue;
      }
      const px = x(point.time), py = y(value);
      if (previousTime === undefined || point.time - previousTime > 2 * 3600000) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
      ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
      previousTime = point.time;
    }
    ctx.stroke();
  }
}


function downloadReminder(form) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const start = form.elements.day.value.replaceAll("-", "") + "T" + form.elements.time.value.replace(":", "") + "00";
  const calendar = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Apartment Journal//Ventilation//EN",
    "BEGIN:VTIMEZONE", "TZID:Europe/Zurich",
    "BEGIN:DAYLIGHT", "DTSTART:19960331T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "END:DAYLIGHT",
    "BEGIN:STANDARD", "DTSTART:19961027T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "END:STANDARD",
    "END:VTIMEZONE", "BEGIN:VEVENT", `UID:${crypto.randomUUID()}@apartment-journal`, `DTSTAMP:${stamp}`,
    `DTSTART;TZID=Europe/Zurich:${start}`, "DURATION:PT5M", "RRULE:FREQ=DAILY",
    "SUMMARY:Check whether to air the apartment", "DESCRIPTION:Check the ventilation advice in Apartment Journal before airing for humidity control.",
    "BEGIN:VALARM", "TRIGGER:PT0M", "ACTION:DISPLAY", "DESCRIPTION:Air the holiday apartment", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([calendar], { type: "text/calendar" }));
  link.download = "ventilation-reminder.ics";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return "Import the downloaded calendar event to enable the daily reminder.";
}

function useQuery(load, dependencies, report, empty = []) {
  const [result, setResult] = useState(empty);
  useEffect(() => {
    const controller = new AbortController();
    setResult(empty);
    load(controller.signal).then(value => {
      if (!controller.signal.aborted) setResult(value);
    }).catch(error => {
      if (!controller.signal.aborted) report(error.message);
    });
    return () => controller.abort();
  }, dependencies);
  return result;
}

function useAction(report) {
  const [busy, setBusy] = useState(false);
  return [busy, async work => {
    if (busy) return;
    setBusy(true);
    report("");
    try { await work(); }
    catch (error) { report(error.message); }
    finally { setBusy(false); }
  }];
}

function TopBar({ user, report }) {
  const [busy, run] = useAction(report);
  return html`
    <header className="topbar">
      <div className="container-fluid shell d-flex flex-wrap align-items-center justify-content-between gap-3 px-3 px-lg-4 py-3">
        <div className="d-flex align-items-center gap-3">
          <span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6" /></svg></span>
          <span className="fw-semibold fs-5">Apartment journal</span>
        </div>
        ${user && html`<div className="d-flex flex-wrap align-items-center gap-3">
          <span className="account small">${user.email}</span>
          <button className="btn btn-sm btn-outline-light" disabled=${busy} onClick=${() => run(async () => check(await db.auth.signOut()))}>Sign out</button>
        </div>`}
      </div>
    </header>`;
}

function SignIn({ report }) {
  const [busy, run] = useAction(report);
  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    run(async () => {
      check(await db.auth.signInWithPassword({
        email: form.elements.email.value.trim(),
        password: form.elements.password.value,
      }));
      form.reset();
    });
  }
  return html`<section className="signin"><div className="row g-3 align-items-stretch">
    <div className="col-md-6"><div className="page-intro h-100 d-flex flex-column justify-content-center">
      <h1>Apartment journal</h1><p className="mb-0">Track indoor climate and stay costs for your holiday apartment.</p>
    </div></div>
    <div className="col-md-6"><div className="panel h-100">
      <h2 className="mb-3">Sign in</h2>
      <form className="d-grid gap-3" method="post" onSubmit=${submit}>
        <label>Email <input className="form-control" name="email" type="email" autoComplete="username" required /></label>
        <label>Password <input className="form-control" name="password" type="password" autoComplete="current-password" required /></label>
        <button className="btn btn-primary" disabled=${busy}>Sign in</button>
      </form>
    </div></div>
  </div></section>`;
}

function Metric({ label, value, detail }) {
  return html`<div className="metric">${label}<strong className="value">${value}</strong>${detail && html`<small>${detail}</small>`}</div>`;
}

const readingTime = reading => Date.parse(reading.measured_at);

function closestReading(readings, target) {
  let first = 0;
  let last = readings.length - 1;
  while (first < last) {
    const mid = Math.floor((first + last) / 2);
    if (readingTime(readings[mid]) > target) first = mid + 1;
    else last = mid;
  }
  return first > 0 && Math.abs(readingTime(readings[first - 1]) - target) <= Math.abs(readingTime(readings[first]) - target) ? first - 1 : first;
}

function Chart({ title, readings, field, target }) {
  const canvas = useRef(null);
  const [selection, setSelection] = useState(null);
  const selectedIndex = selection?.readings === readings ? selection.index : null;
  const reading = selectedIndex === null ? null : readings[selectedIndex];
  const newest = readingTime(readings[0]);
  const oldest = readingTime(readings.at(-1));
  const position = reading && (newest === oldest ? .5 : (readingTime(reading) - oldest) / (newest - oldest));
  const outdoor = reading?.["outdoor_" + field];
  const units = field === "humidity" ? "%" : " °C";
  const hasOutdoor = readings.some(row => row["outdoor_" + field] != null);
  useEffect(() => {
    const element = canvas.current;
    const draw = () => plot(element, readings, field, target);
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    draw();
    return () => observer.disconnect();
  }, [readings, field, target]);
  function select(index) {
    setSelection(previous => previous?.readings === readings && previous.index === index ? previous : { readings, index });
  }
  function point(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const plotWidth = rect.width - chartLeft - chartRight;
    if (plotWidth <= 0) return;
    const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left - chartLeft) / plotWidth));
    const timestamp = oldest + fraction * (newest - oldest);
    select(closestReading(readings, timestamp));
  }
  function moveSelection(event) {
    if (event.key === "Escape") {
      setSelection(null);
      return;
    }
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const offset = event.key === "ArrowLeft" ? 1 : -1;
    select(selectedIndex === null ? 0 : Math.max(0, Math.min(readings.length - 1, selectedIndex + offset)));
  }
  return html`<figure>
    <h3>${title}</h3>
    <figcaption className="chart-legend">
      <span><i aria-hidden="true"></i>Indoor</span>
      ${hasOutdoor ? html`<span><i className="outdoor" aria-hidden="true"></i>Outdoor · Klosters</span>` :
        html`<span>No outdoor data for these readings</span>`}
      ${target !== undefined && html`<span><i className="threshold" aria-hidden="true"></i>${target}% indoor threshold</span>`}
    </figcaption>
    <div className="chart-panel" style=${{ "--chart-left": chartLeft + "px", "--chart-right": chartRight + "px", "--reading-x": (position * 100) + "%" }}>
      <canvas ref=${canvas} role="img" tabIndex="0"
        aria-label=${title + (hasOutdoor ? ", indoors and outdoors in Klosters" : ", indoors") + ". Use the arrow keys to inspect readings."}
        onPointerMove=${event => { if (event.pointerType !== "touch") point(event); }}
        onPointerDown=${point}
        onPointerLeave=${event => { if (event.pointerType !== "touch") setSelection(null); }}
        onKeyDown=${moveSelection} onBlur=${() => setSelection(null)}></canvas>
      ${reading && html`
        <span className="chart-cursor-track" aria-hidden="true"></span>
        <div className="chart-reading" role="status">
          <strong>${chartDateTime.format(new Date(reading.measured_at))}</strong>
          <div>Indoor <b>${reading[field] + units}</b></div>
          <div>Outdoor · Klosters <b>${outdoor == null ? "Unavailable" : outdoor + units}</b></div>
        </div>`}
    </div>
  </figure>`;
}

function Climate({ revision, report }) {
  const [selectedRoom, setRoom] = useState("");
  const [period, setPeriod] = useState("30");
  const rooms = useQuery(async signal => check(await db.rpc("reading_rooms").abortSignal(signal)), [revision], report);
  const room = rooms.includes(selectedRoom) ? selectedRoom : rooms[0] ?? "";
  const readings = useQuery(async signal => {
    if (!room) return [];
    const cutoff = period === "all" ? null : new Date(Date.now() - Number(period) * 86400000).toISOString();
    return pages(() => {
      const query = db.from("readings").select("measured_at,temperature,humidity,outdoor_temperature,outdoor_humidity").eq("room", room).order("measured_at", { ascending: false });
      return cutoff ? query.gte("measured_at", cutoff) : query;
    }, signal);
  }, [room, period, revision], report);
  const latest = readings[0];
  const fresh = latest && Date.now() - Date.parse(latest.measured_at) <= 2 * 3600000;
  const warning = fresh && latest.humidity > 50;
  const advice = latest && ventilationAdvice(latest);
  const high = readings.filter(row => row.humidity > 50).length;
  return html`<section className="panel">
    <div className="d-flex flex-wrap justify-content-between align-items-end gap-3">
      <h2>Indoor climate</h2>
      <div className="form-grid">
        <label>Room <select className="form-select" value=${room} onChange=${e => setRoom(e.target.value)}>
          ${rooms.map(name => html`<option key=${name} value=${name}>${name}</option>`)}
        </select></label>
        <label>History <select className="form-select" value=${period} onChange=${e => setPeriod(e.target.value)}>
          <option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option><option value="all">All readings</option>
        </select></label>
      </div>
    </div>
    <div className=${warning ? "notice warning" : "notice"}>
      ${latest ? "Latest reading · " + dateTime.format(new Date(latest.measured_at)) + " Zurich time" :
        room ? "No readings in this period." : html`<a href="#/settings">Import your HomePod CSV</a> to see the indoor climate.`}
      ${advice && html`<p className="mb-0 mt-1"><strong>Ventilation</strong> · ${advice.message}</p>`}
    </div>
    ${latest && html`
      <div className="grid">
        <${Metric} label="Latest temperature" value=${latest.temperature + " °C"} />
        <${Metric} label="Latest humidity" value=${latest.humidity + "%"} />
        <${Metric} label="Readings above 50%" value=${Math.round(high / readings.length * 100) + "%"} detail=${high + " of " + readings.length + " readings in this period"} />
        <${Metric} label="Outdoors in Klosters"
          value=${latest.outdoor_temperature == null ? "—" : latest.outdoor_temperature + " °C"}
          detail=${latest.outdoor_humidity == null ? "No weather for this reading" : latest.outdoor_humidity + "% relative humidity"} />
      </div>
      <${Chart} title="Relative humidity (%)" readings=${readings} field="humidity" target=${50} />
      <${Chart} title="Temperature (°C)" readings=${readings} field="temperature" />
      <details><summary>Recent measurements</summary><div className="table-responsive"><table className="table table-hover">
        <thead><tr><th>Measured in Zurich time</th><th>Indoor temperature</th><th>Indoor humidity</th><th>Outdoor temperature</th><th>Outdoor humidity</th></tr></thead>
        <tbody>${readings.slice(0, 50).map(row => html`<tr key=${row.measured_at}>
          <td>${dateTime.format(new Date(row.measured_at))}</td><td>${row.temperature} °C</td><td>${row.humidity}%</td>
          <td>${row.outdoor_temperature == null ? "—" : row.outdoor_temperature + " °C"}</td>
          <td>${row.outdoor_humidity == null ? "—" : row.outdoor_humidity + "%"}</td>
        </tr>`)}</tbody>
      </table></div></details>
      <p className="muted mt-3 mb-0">Outdoor values are hourly model estimates for Klosters from <a href="https://open-meteo.com/">Open-Meteo</a>.</p>`}
    <p className="muted mt-3 mb-0">Swiss FOPH guidance for the heating season is 30–50% indoor relative humidity. Cold walls can collect condensation even when room humidity is within that range. The HomePod measures room air, so these readings cannot confirm mould. <a href="https://www.bag.admin.ch/de/korrektes-lueften-und-heizen">Swiss FOPH ventilation guidance</a></p>
  </section>`;
}

function Reminder({ report }) {
  return html`<section className="panel">
    <h2>Ventilation reminder</h2>
    <p>Use a daily calendar reminder to check the ventilation advice when the apartment is occupied.</p>
    <form className="form-grid" onSubmit=${e => { e.preventDefault(); report(downloadReminder(e.currentTarget)); }}>
      <label>First day <input className="form-control" type="date" name="day" defaultValue=${today} required /></label>
      <label>Time in Zurich <input className="form-control" type="time" name="time" defaultValue="09:00" required /></label>
      <button className="btn btn-primary">Download calendar reminder</button>
    </form>
  </section>`;
}

const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");

function Imports({ user, report, onImport }) {
  const [uploadKey, setUploadKey] = useState("");
  const [uploading, upload] = useAction(report);
  const [changingKey, changeKey] = useAction(report);
  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = form.elements.csv.files[0];
    upload(async () => {
      const { session } = check(await db.auth.getSession());
      if (session?.user.id !== user.id) throw Error("Sign in again to import readings.");
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { apikey: publishableKey, Authorization: "Bearer " + session.access_token, "Content-Type": "text/csv" },
        body: file,
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || result.message || "Import failed.");
      form.reset();
      onImport();
      const weather = result.added && Number.isInteger(result.weather_added)
        ? " Klosters weather saved for " + result.weather_added + " of " + result.added + " new readings."
        : "";
      report(("Imported " + result.added + " readings. " + result.duplicates + " already existed." + weather + " " + result.message).trim());
    });
  }
  function generate() {
    changeKey(async () => {
      const key = hex(crypto.getRandomValues(new Uint8Array(32)));
      const digest = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))));
      check(await db.from("upload_keys").upsert({ user_id: user.id, digest }));
      setUploadKey(key);
    });
  }
  function revoke() {
    changeKey(async () => {
      check(await db.from("upload_keys").delete().eq("user_id", user.id));
      setUploadKey("");
      report("Upload key revoked.");
    });
  }
  return html`<section className="panel">
    <h2>HomePod CSV</h2>
    <form className="form-grid" onSubmit=${submit}>
      <label>CSV file <input className="form-control" name="csv" type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" required /></label>
      <button className="btn btn-primary" disabled=${uploading}>Import readings</button>
    </form>
    <details><summary>Connect Apple Shortcuts</summary>
      <p>POST your CSV file as the request body. Set the <code>x-upload-key</code> header using the key generated below.</p>
      <label>Upload URL <input className="form-control" value=${uploadUrl} readOnly /></label>
      <div className="form-grid my-3">
        <button className="btn btn-primary" type="button" disabled=${changingKey} onClick=${generate}>Generate or replace key</button>
        <button className="btn btn-outline-secondary" type="button" disabled=${changingKey} onClick=${revoke}>Revoke key</button>
      </div>
      <output>${uploadKey}</output>
      <p className="muted mt-3 mb-0">After uploading, use <code>remind</code> from the response in an If action. If true, show <code>message</code> as a notification. Generating a new key replaces the previous one.</p>
    </details>
  </section>`;
}


const defaultPricing = { monthly_rent: 200000, summer_rate: 25000, winter_rate: 35000 };
const dayMs = 86400000;
const stayDateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const percentage = new Intl.NumberFormat("en-CH", { style: "percent", maximumFractionDigits: 1 });
const shortMonth = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const longMonth = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" });
const emptyStay = { check_in: "", check_out: "" };

const dateTimeUtc = day => Date.parse(day + "T00:00:00Z");
const nextMonth = month => {
  const end = new Date(dateTimeUtc(month + "-01"));
  end.setUTCMonth(end.getUTCMonth() + 1);
  return end.toISOString().slice(0, 10);
};
const nightsBetween = (start, end) => (dateTimeUtc(end) - dateTimeUtc(start)) / dayMs;

function stayNightsInMonth(stay, monthStart, monthEnd) {
  const start = stay.check_in > monthStart ? stay.check_in : monthStart;
  const end = stay.check_out < monthEnd ? stay.check_out : monthEnd;
  return Math.max(0, nightsBetween(start, end));
}

function stayComparison(stays, month, pricing) {
  const monthStart = month + "-01";
  const monthEnd = nextMonth(month);
  const nights = stays.reduce((sum, stay) => sum + stayNightsInMonth(stay, monthStart, monthEnd), 0);
  const monthNumber = Number(month.slice(5));
  const summer = monthNumber >= 6 && monthNumber <= 10;
  const rate = summer ? pricing.summer_rate : pricing.winter_rate;
  const estimate = nights * rate;
  return { nights, rate, summer, estimate, difference: estimate - pricing.monthly_rent, ratio: estimate / pricing.monthly_rent };
}

function AnnualComparison({ months, year, month, setMonth }) {
  const maxRatio = Math.max(1.25, ...months.map(entry => entry.ratio));
  const changeYear = offset => setMonth(String(Number(year) + offset).padStart(4, "0") + month.slice(4));
  return html`<figure className="annual-comparison my-4" aria-labelledby="annual-comparison-title">
    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
      <h3 id="annual-comparison-title" className="mb-0">${year} cost comparison</h3>
      <div className="btn-group btn-group-sm" role="group" aria-label="Comparison year">
        <button type="button" className="btn btn-outline-secondary" disabled=${year === "0001"} onClick=${() => changeYear(-1)}>Previous year</button>
        <button type="button" className="btn btn-outline-secondary" disabled=${year === "9998"} onClick=${() => changeYear(1)}>Next year</button>
      </div>
    </div>
    <figcaption className="muted mb-2">Estimated booking cost as a share of rent. The dashed line marks 100% break-even. Select a month for details.</figcaption>
    <div className="annual-chart" style=${{ "--break-even": 100 / maxRatio + "%" }}>
      ${months.map(entry => html`<button key=${entry.month} type="button" className="annual-row"
        aria-pressed=${entry.month === month}
        aria-label=${longMonth.format(entry.date) + ": " + percentage.format(entry.ratio) + " of rent, " + entry.nights + (entry.nights === 1 ? " night" : " nights")}
        onClick=${() => setMonth(entry.month)}>
        <span aria-hidden="true">${shortMonth.format(entry.date)}</span>
        <span className="annual-track" aria-hidden="true">
          <span className=${entry.ratio >= 1 ? "annual-bar at-target" : "annual-bar"}
            style=${{ width: entry.ratio / maxRatio * 100 + "%" }}></span>
        </span>
        <span aria-hidden="true">${percentage.format(entry.ratio)}</span>
      </button>`)}
    </div>
  </figure>`;
}

function StayComparison({ user, report, pricing }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [revision, refresh] = useState(0);
  const [draft, setDraft] = useState(emptyStay);
  const [busy, run] = useAction(report);
  const monthStart = month + "-01";
  const monthEnd = nextMonth(month);
  const year = month.slice(0, 4);
  const yearStart = year + "-01-01";
  const yearEnd = String(Number(year) + 1).padStart(4, "0") + "-01-01";
  const yearStays = useQuery(signal => pages(() => db.from("apartment_stays")
    .select("id,check_in,check_out").lt("check_in", yearEnd).gt("check_out", yearStart)
    .order("check_in", { ascending: false }).order("id"), signal), [year, revision], report, null);
  const stays = yearStays?.filter(stay => stay.check_in < monthEnd && stay.check_out > monthStart);
  const months = pricing && yearStays && Array.from({ length: 12 }, (_, index) => {
    const monthKey = year + "-" + String(index + 1).padStart(2, "0");
    return { month: monthKey, date: dateTimeUtc(monthKey + "-01"), ...stayComparison(yearStays, monthKey, pricing) };
  });
  const totals = months?.find(entry => entry.month === month);
  function setField(event) {
    const { name, value } = event.currentTarget;
    setDraft(previous => ({ ...previous, [name]: value }));
  }
  function save(event) {
    event.preventDefault();
    run(async () => {
      const { check_in, check_out } = draft;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(check_in) || !/^\d{4}-\d{2}-\d{2}$/.test(check_out) ||
          !(nightsBetween(check_in, check_out) > 0)) throw Error("Check-out must be after check-in.");
      const fields = { user_id: user.id, check_in, check_out };
      const query = draft.id ? db.from("apartment_stays").update(fields).eq("id", draft.id).eq("user_id", user.id)
        : db.from("apartment_stays").insert(fields);
      const result = await query.select("id").single();
      if (result.error?.code === "23P01") throw Error("These dates overlap a saved stay. Edit that stay or choose different dates.");
      check(result);
      if (!stayNightsInMonth(fields, monthStart, monthEnd)) setMonth(check_in.slice(0, 7));
      setDraft(emptyStay);
      refresh(value => value + 1);
      report(draft.id ? "Stay updated." : "Stay saved.");
    });
  }
  function remove(stay) {
    if (!confirm("Remove this stay?")) return;
    run(async () => {
      check(await db.from("apartment_stays").delete().eq("id", stay.id).eq("user_id", user.id).select("id").single());
      if (draft.id === stay.id) setDraft(emptyStay);
      refresh(value => value + 1);
      report("Stay removed.");
    });
  }
  let outcome = "No nights logged.";
  if (totals?.nights) {
    const difference = totals.difference;
    outcome = difference === 0 ? "Break-even." : "Apartment " + (difference > 0 ? "cheaper" : "more expensive") +
      " by " + chf.format(Math.abs(difference) / 100) + ".";
  }
  return html`<section className="panel" aria-labelledby="stay-comparison-title">
    <div className="d-flex flex-wrap align-items-end justify-content-between gap-2">
      <div>
        <h2 id="stay-comparison-title">Was the apartment worth it?</h2>
        <p className="muted mb-0">Compare your nights in Klosters with the estimated cost of booking elsewhere.</p>
      </div>
      <label>Comparison month <input className="form-control" type="month" value=${month} min="0001-01" max="9998-12"
        onChange=${event => { if (event.target.value && event.target.validity.valid) setMonth(event.target.value); }} /></label>
    </div>
    ${months && html`<${AnnualComparison} months=${months} year=${year} month=${month} setMonth=${setMonth} />`}
    ${totals && html`<div className="grid">
      <${Metric} label="Monthly apartment cost" value=${chf.format(pricing.monthly_rent / 100)}
        detail=${totals.nights + (totals.nights === 1 ? " night logged" : " nights logged")} />
      <${Metric} label="Estimated booking cost" value=${chf.format(totals.estimate / 100)}
        detail=${chf.format(totals.rate / 100) + " per night · " + (totals.summer ? "Summer" : "Winter")} />
      <${Metric} label="Booking estimate as % of rent" value=${percentage.format(totals.ratio)} detail=${outcome} />
    </div>`}
    <p className="muted mt-2">Above 100% means the apartment cost less. Each night counts in the month it starts. <a href="#/settings">Edit comparison rates</a></p>
    <form onSubmit=${save}>
      <h3>${draft.id ? "Edit stay" : "Log a stay"}</h3>
      <div className="form-grid">
        <label>Check-in <input className="form-control" type="date" name="check_in" value=${draft.check_in} onChange=${setField} required /></label>
        <label>Check-out <input className="form-control" type="date" name="check_out" value=${draft.check_out} onChange=${setField} required /></label>
        <button className="btn btn-primary" disabled=${busy}>${draft.id ? "Save changes" : "Save stay"}</button>
        ${draft.id && html`<button type="button" className="btn btn-outline-secondary" disabled=${busy} onClick=${() => setDraft(emptyStay)}>Cancel</button>`}
      </div>
    </form>
    ${stays && stays.length > 0 && html`
      <div className="table-responsive mt-4"><table className="table table-hover align-middle">
        <thead><tr><th>Stay</th><th>Nights this month</th><th>Estimated booking cost</th><th>Actions</th></tr></thead>
        <tbody>${stays.map(stay => {
          const nights = stayNightsInMonth(stay, monthStart, monthEnd);
          return html`<tr key=${stay.id}>
            <td>${stayDateFormat.format(dateTimeUtc(stay.check_in))} – ${stayDateFormat.format(dateTimeUtc(stay.check_out))}</td>
            <td>${nights}</td>
            <td>${totals ? chf.format(nights * totals.rate / 100) : "—"}</td>
            <td><div className="d-flex gap-2">
              <button className="btn btn-sm btn-outline-secondary" disabled=${busy} onClick=${() => setDraft(stay)}>Edit</button>
              <button className="btn btn-sm btn-outline-secondary" disabled=${busy} onClick=${() => remove(stay)}>Remove</button>
            </div></td>
          </tr>`;
        })}</tbody>
      </table></div>`}
  </section>`;
}

function PriceSettings({ user, pricing, report, onSave }) {
  const [busy, run] = useAction(report);
  const fields = [
    ["monthly_rent", "Monthly apartment cost (CHF)"],
    ["summer_rate", "June–October per night (CHF)"],
    ["winter_rate", "November–May per night (CHF)"],
  ];
  function save(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    run(async () => {
      const rates = Object.fromEntries(fields.map(([name]) => [name, Math.round(Number(values.get(name)) * 100)]));
      if (Object.values(rates).some(value => !Number.isInteger(value) || value < 1 || value > 2147483647)) {
        throw Error("Enter positive amounts in CHF.");
      }
      check(await db.from("apartment_pricing").upsert({ user_id: user.id, ...rates }));
      onSave();
      report("Comparison rates saved.");
    });
  }
  return html`<section className="panel">
    <h2>Stay comparison rates</h2>
    <p className="muted">Use a nightly estimate for a hotel room or a comparable Airbnb in Klosters.</p>
    ${pricing && html`<form className="form-grid" key=${fields.map(([name]) => pricing[name]).join(":")} onSubmit=${save}>
      ${fields.map(([name, label]) => html`<label key=${name}>${label}
        <input className="form-control" name=${name} type="number" inputMode="decimal" min="0.01"
          max="21474836.47" step="0.01" defaultValue=${(pricing[name] / 100).toFixed(2)} required />
      </label>`)}
      <button className="btn btn-primary" disabled=${busy}>Save rates</button>
    </form>`}
  </section>`;
}

function Dashboard({ route, user, report }) {
  const [revision, refresh] = useState(0);
  const [pricingRevision, refreshPricing] = useState(0);
  const pricing = useQuery(async signal => check(await db.from("apartment_pricing")
    .select("monthly_rent,summer_rate,winter_rate").eq("user_id", user.id).abortSignal(signal).maybeSingle()) ?? defaultPricing,
  [user.id, pricingRevision], report, null);
  const [title, description] = routes.get(route);
  const overview = route === "dashboard";
  return html`<div className="journal-layout">
    <nav className="nav nav-pills flex-lg-column gap-1 side-nav" aria-label="Apartment journal">
      ${Array.from(routes, ([name, [label]]) => html`<a key=${name} className="nav-link" href=${"#/" + name} aria-current=${route === name ? "page" : undefined}>${label}</a>`)}
    </nav>
    <div>
      <div className="page-intro"><h1 className="mb-1">${title}</h1><p className="mb-0">${description}</p></div>
      <div hidden=${!overview && route !== "climate"}>
        <${Climate} revision=${revision} report=${report} />
        <${Reminder} report=${report} />
      </div>
      <div hidden=${!overview && route !== "stays"}>
        <${StayComparison} user=${user} report=${report} pricing=${pricing} />
      </div>
      <div hidden=${route !== "settings"}>
        <${PriceSettings} user=${user} report=${report} pricing=${pricing} onSave=${() => refreshPricing(value => value + 1)} />
        <${Imports} user=${user} report=${report} onImport=${() => refresh(value => value + 1)} />
      </div>
    </div>
  </div>`;
}

function hashRoute() {
  const route = location.hash.startsWith("#/") ? location.hash.slice(2) : "";
  if (route === "import") return "settings";
  return route === "ledger" ? "stays" : route;
}

function App() {
  const [user, setUser] = useState(undefined);
  const [status, report] = useState("");
  const [requested, setRequested] = useState(hashRoute);
  const returnRoute = useRef(routes.has(requested) ? requested : "dashboard");
  const verified = useRef(null);
  useEffect(() => {
    let revision = 0;
    const { data: { subscription } } = db.auth.onAuthStateChange((_event, session) => {
      const current = ++revision;
      if (!session) {
        verified.current = null;
        setUser(null);
        return;
      }
      if (session.user.id === verified.current) return;
      if (verified.current) {
        verified.current = null;
        setUser(undefined);
      }
      setTimeout(async () => {
        if (current !== revision) return;
        try {
          const { user: account } = check(await db.auth.getUser(session.access_token));
          if (current !== revision) return;
          verified.current = account?.id ?? null;
          setUser(account);
          report("");
        } catch (error) {
          if (current !== revision) return;
          setUser(null);
          report(error.message);
        }
      }, 0);
    });
    return () => { revision++; subscription.unsubscribe(); };
  }, []);
  useEffect(() => {
    const readRoute = () => setRequested(hashRoute());
    window.addEventListener("hashchange", readRoute);
    return () => window.removeEventListener("hashchange", readRoute);
  }, []);
  const route = routes.has(requested) ? requested : returnRoute.current;
  useEffect(() => {
    if (routes.has(requested)) returnRoute.current = requested;
    if (user === undefined) return;
    const hash = "#/" + (user ? route : "sign-in");
    if (location.hash !== hash) history.replaceState(history.state, "", hash);
    if (hashRoute() !== requested) setRequested(hashRoute());
  }, [requested, route, user]);
  return html`
    <${TopBar} user=${user} report=${report} />
    <main className="container-fluid shell px-3 px-lg-4 py-4">
      <p id="status" role="status" aria-live="polite">${user === undefined ? "Checking your session…" : status}</p>
      ${user === null && html`<${SignIn} report=${report} />`}
      ${user && html`<${Dashboard} key=${user.id} route=${route} user=${user} report=${report} />`}
    </main>`;
}

createRoot(document.getElementById("root")).render(html`<${App} />`);
