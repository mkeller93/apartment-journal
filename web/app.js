import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "https://esm.sh/react-dom@19.2.3/client?external=react";
import htm from "https://cdn.jsdelivr.net/npm/htm@3.1.1/+esm";
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm";
import { ventilationAdvice } from "../supabase/functions/climate/ventilation.mjs";

const html = htm.bind(React.createElement);
const { url, publishableKey } = window.apartmentConfig;
const db = createClient(url, publishableKey);
const uploadUrl = url + "/functions/v1/climate";
const ventilationUrl = uploadUrl + "/ventilation";
const vacuumCheckUrl = uploadUrl + "/vacuum/check";
const vacuumConfirmUrl = uploadUrl + "/vacuum/confirm";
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
const zurichOffset = new Intl.DateTimeFormat("en-GB", { timeZone: zone, timeZoneName: "longOffset" });
const chf = new Intl.NumberFormat("en-CH", { style: "currency", currency: "CHF" });
const routes = new Map([
  ["dashboard", ["Overview", "Indoor climate and stay costs for your holiday apartment."]],
  ["trip", ["Upcoming trip", "Check your next stay in Klosters and plan meals for it."]],
  ["climate", ["Indoor climate", "Review temperature and humidity by room."]],
  ["stays", ["Apartment stays", "Log stays and compare the annual cost of booking elsewhere."]],
  ["car", ["Car expenses", "Estimate Škoda Enyaq charging costs for your Klosters stays."]],
  ["settings", ["Settings", "Manage comparison rates, EV charging, and Apple Shortcuts."]],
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
const ventilationColor = "#7851a9";
const roomColors = ["#21604f", "#b5442e", "#536028", "#a23479", "#85532d", "#4148a6"];

function roomColor(index) {
  return roomColors[index] ?? `hsl(${index * 137.508 % 360} 65% 34%)`;
}

function chartTimeline(readings, events) {
  const byTime = new Map();
  for (const reading of readings) {
    const time = Date.parse(reading.measured_at);
    const point = byTime.get(time) ?? { time, readings: [], airings: 0 };
    point.readings.push(reading);
    byTime.set(time, point);
  }
  for (const event of events) {
    const time = Date.parse(event.aired_at);
    const point = byTime.get(time) ?? { time, readings: [], airings: 0 };
    point.airings++;
    byTime.set(time, point);
  }
  return [...byTime.values()].sort((a, b) => b.time - a.time);
}

function chartSeries(timeline, rooms, field) {
  const indoor = new Map(rooms.map((room, index) => [
    room, { id: "room:" + room, label: room, color: roomColor(index), dash: [], points: [] },
  ]));
  const outdoor = { id: "outdoor", label: "Outdoor · Klosters", color: "#286ba4", dash: [6, 4], points: [] };
  const outdoorField = "outdoor_" + field;
  for (let index = timeline.length - 1; index >= 0; index--) {
    const { time, readings } = timeline[index];
    for (const row of readings) {
      indoor.get(row.room).points.push({ time, value: row[field] });
    }
    if (readings.length) {
      outdoor.points.push({ time, value: readings.find(row => row[outdoorField] != null)?.[outdoorField] ?? null });
    }
  }
  return [...indoor.values(), outdoor].filter(series => series.points.some(point => point.value != null));
}

function plot(canvas, timeline, series, target, showVentilation) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height || !timeline.length) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  let min = target ?? Infinity, max = target ?? -Infinity;
  for (const { points } of series) {
    for (const { value } of points) {
      if (value == null) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  const low = Math.floor(min - 1);
  const high = Math.ceil(max + 1);
  const first = timeline.at(-1).time, last = timeline[0].time;
  const left = chartLeft, right = width - chartRight, top = 10, bottom = height - 26;
  const x = time => first === last ? (left + right) / 2 : left + (time - first) / (last - first) * (right - left);
  const y = value => bottom - (value - low) / (high - low) * (bottom - top);
  ctx.font = "12px system-ui";
  ctx.fillStyle = "#4c6056";
  ctx.strokeStyle = "#dee7df";
  for (let i = 0; (series.length || target !== undefined) && i <= 4; i++) {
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
  for (const { points, color, dash } of series) {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(dash);
    ctx.beginPath();
    let previousTime;
    for (const { time, value } of points) {
      if (value == null) {
        previousTime = undefined;
        continue;
      }
      const px = x(time), py = y(value);
      if (previousTime === undefined || time - previousTime > 2 * 3600000) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
      ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
      previousTime = time;
    }
    ctx.stroke();
  }
  if (!showVentilation) return;
  ctx.strokeStyle = ventilationColor;
  ctx.fillStyle = ventilationColor;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([3, 3]);
  for (const point of timeline) {
    if (!point.airings) continue;
    const px = x(point.time);
    ctx.beginPath(); ctx.moveTo(px, top + 4); ctx.lineTo(px, bottom); ctx.stroke();
    ctx.beginPath(); ctx.arc(px, top + 4, 3.5, 0, 2 * Math.PI); ctx.fill();
  }
}



function useQuery(load, dependencies, report, empty = [], keepPrevious = false) {
  const [result, setResult] = useState(empty);
  useEffect(() => {
    const controller = new AbortController();
    if (!keepPrevious) setResult(empty);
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

function closestChartPoint(timeline, target) {
  let first = 0;
  let last = timeline.length - 1;
  while (first < last) {
    const mid = Math.floor((first + last) / 2);
    if (timeline[mid].time > target) first = mid + 1;
    else last = mid;
  }
  return first > 0 && Math.abs(timeline[first - 1].time - target) <= Math.abs(timeline[first].time - target) ? first - 1 : first;
}

function Chart({ title, timeline, rooms, field, target }) {
  const dialog = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [hidden, setHidden] = useState(() => new Set());
  const series = useMemo(() => chartSeries(timeline, rooms, field), [timeline, rooms, field]);
  function toggleSeries(id) {
    setHidden(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  const chartProps = { title, timeline, series, field, target, hidden, toggleSeries };
  if (!timeline.length) return null;
  return html`<figure>
    <div className="chart-heading">
      <h3>${title}</h3>
      <button type="button" className="btn btn-sm btn-outline-secondary" aria-haspopup="dialog"
        aria-label=${"Full screen: " + title} onClick=${() => {
          dialog.current.showModal();
          setExpanded(true);
        }}>Full screen</button>
    </div>
    <${ChartPlot} ...${chartProps} />
    <dialog ref=${dialog} className="chart-dialog" aria-label=${title} onClose=${() => setExpanded(false)}>
      <div className="chart-heading">
        <h3>${title}</h3>
        <button type="button" className="btn btn-sm btn-outline-secondary" autoFocus
          onClick=${() => dialog.current.close()}>Exit full screen</button>
      </div>
      ${expanded && html`<${ChartPlot} ...${chartProps} />`}
    </dialog>
  </figure>`;
}

function ChartPlot({ title, timeline, series, field, target, hidden, toggleSeries }) {
  const canvas = useRef(null);
  const [selection, setSelection] = useState(null);
  const visibleSeries = useMemo(() => series.filter(({ id }) => !hidden.has(id)), [series, hidden]);
  const showThreshold = series.length > 0 && target !== undefined;
  const visibleTarget = showThreshold && !hidden.has("threshold") ? target : undefined;
  const showVentilation = !hidden.has("ventilation");
  const showOutdoor = !hidden.has("outdoor");
  const outdoorField = "outdoor_" + field;
  const inspectable = useMemo(() => timeline.filter(({ airings, readings }) =>
    (showVentilation && airings > 0) || readings.some(row =>
      (!hidden.has("room:" + row.room) && row[field] != null) ||
      (showOutdoor && row[outdoorField] != null)
    )
  ), [timeline, hidden, field, outdoorField, showVentilation, showOutdoor]);
  const selectedIndex = selection?.timeline === inspectable ? selection.index : null;
  const selected = selectedIndex === null ? null : inspectable[selectedIndex];
  const newest = timeline[0].time;
  const oldest = timeline.at(-1).time;
  const position = selected && (newest === oldest ? .5 : (selected.time - oldest) / (newest - oldest));
  const outdoor = selected?.readings.find(row => row[outdoorField] != null)?.[outdoorField];
  const units = field === "humidity" ? "%" : " °C";
  useEffect(() => {
    const element = canvas.current;
    const draw = () => plot(element, timeline, visibleSeries, visibleTarget, showVentilation);
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    draw();
    return () => observer.disconnect();
  }, [timeline, visibleSeries, visibleTarget, showVentilation]);
  function select(index) {
    setSelection(previous => previous?.timeline === inspectable && previous.index === index ? previous : { timeline: inspectable, index });
  }
  function point(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const plotWidth = rect.width - chartLeft - chartRight;
    if (plotWidth <= 0 || !inspectable.length) return;
    const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left - chartLeft) / plotWidth));
    const timestamp = oldest + fraction * (newest - oldest);
    select(closestChartPoint(inspectable, timestamp));
  }
  function moveSelection(event) {
    if (event.key === "Escape") {
      setSelection(null);
      return;
    }
    if (!inspectable.length || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    const offset = event.key === "ArrowLeft" ? 1 : -1;
    select(selectedIndex === null ? 0 : Math.max(0, Math.min(inspectable.length - 1, selectedIndex + offset)));
  }
  const legend = [
    ...series.map(({ id, label, color, dash }) => ({ id, label, color, lineStyle: dash.length ? "dashed" : "solid" })),
    ...(showThreshold ? [{ id: "threshold", label: target + "% indoor threshold", color: "#a26624", lineStyle: "dotted" }] : []),
    { id: "ventilation", label: "Ventilation", color: ventilationColor, lineStyle: "dashed" },
  ];
  return html`<div className="chart-plot">
    <div className="chart-legend" role="group" aria-label=${title + " series"}>
      ${legend.map(({ id, label, color, lineStyle }) => html`
        <button key=${id} type="button" aria-pressed=${!hidden.has(id)} onClick=${() => toggleSeries(id)}>
          <i aria-hidden="true" style=${{ borderColor: color, borderTopStyle: lineStyle }}></i>${label}
        </button>`)}
    </div>
    <div className="chart-panel" style=${{ "--chart-left": chartLeft + "px", "--chart-right": chartRight + "px", "--reading-x": (position * 100) + "%" }}>
      <canvas ref=${canvas} role="img" tabIndex="0"
        aria-label=${title + ". Use the arrow keys to inspect the visible readings and events."}
        onPointerMove=${event => { if (event.pointerType !== "touch") point(event); }}
        onPointerDown=${point}
        onPointerLeave=${event => { if (event.pointerType !== "touch") setSelection(null); }}
        onKeyDown=${moveSelection} onBlur=${() => setSelection(null)}></canvas>
      ${selected && html`
        <span className="chart-cursor-track" aria-hidden="true"></span>
        <div className="chart-reading" role="status">
          <strong>${chartDateTime.format(new Date(selected.time))}</strong>
          ${showVentilation && selected.airings > 0 && html`<div>${selected.airings === 1 ? "Ventilation logged" : selected.airings + " ventilation events"}</div>`}
          ${selected.readings.filter(row => !hidden.has("room:" + row.room) && row[field] != null)
            .map(row => html`<div key=${row.room}>${row.room} <b>${row[field] + units}</b></div>`)}
          ${showOutdoor && outdoor != null && html`<div>Outdoor · Klosters <b>${outdoor + units}</b></div>`}
        </div>`}
    </div>
  </div>`;
}

function climateCutoff(period, now = Date.now()) {
  if (period === "all") return null;
  if (period !== "today") return new Date(now - Number(period) * 86400000).toISOString();
  const day = axisDay.format(now);
  // Zurich's offset at 00:00 UTC also applies at the preceding local midnight.
  const offset = zurichOffset.formatToParts(Date.parse(day + "T00:00:00Z"))
    .find(part => part.type === "timeZoneName").value.slice(3);
  return new Date(day + "T00:00:00" + offset).toISOString();
}

function Climate({ active, report, events, refreshRevision, onRefresh }) {
  const [selectedRoom, setRoom] = useState("");
  const [period, setPeriod] = useState("30");
  const zurichDay = period === "today" ? axisDay.format() : null;
  const cutoff = useMemo(() => climateCutoff(period), [period, refreshRevision, active, zurichDay]);
  const rooms = useQuery(async signal => active ? check(await db.rpc("reading_rooms").abortSignal(signal)) : [],
    [active, refreshRevision], report, [], true);
  const allReadings = useQuery(async signal => {
    if (!active) return [];
    return pages(() => {
      const query = db.from("readings").select("room,measured_at,temperature,humidity,outdoor_temperature,outdoor_humidity")
        .order("measured_at", { ascending: false }).order("room");
      return cutoff ? query.gte("measured_at", cutoff) : query;
    }, signal);
  }, [active, cutoff, refreshRevision], report);
  const chartRooms = useMemo(() => [...new Set([...rooms, ...allReadings.map(row => row.room)])].sort(), [rooms, allReadings]);
  const room = chartRooms.includes(selectedRoom) ? selectedRoom : rooms[0] ?? chartRooms[0] ?? "";
  const readings = useMemo(() => allReadings.filter(row => row.room === room), [allReadings, room]);
  const timeline = useMemo(() => {
    const since = cutoff ? Date.parse(cutoff) : -Infinity;
    return chartTimeline(allReadings, (events ?? []).filter(event => Date.parse(event.aired_at) >= since));
  }, [allReadings, events, cutoff]);
  const latest = readings[0];
  const fresh = latest && Date.now() - Date.parse(latest.measured_at) <= 2 * 3600000;
  const warning = fresh && latest.humidity > 50;
  const advice = latest && ventilationAdvice(latest);
  const high = readings.filter(row => row.humidity > 50).length;
  return html`<section className="panel">
    <div className="d-flex flex-wrap justify-content-between align-items-end gap-3">
      <div>
        <button type="button" className="btn btn-outline-secondary mb-3" onClick=${onRefresh}>Refresh readings</button>
        <h2 className="mb-0">Indoor climate</h2>
      </div>
      <div className="form-grid climate-filters">
        <label>Summary room <select className="form-select" value=${room} onChange=${e => setRoom(e.target.value)}>
          ${chartRooms.map(name => html`<option key=${name} value=${name}>${name}</option>`)}
        </select></label>
        <label>History <select className="form-select" value=${period} onChange=${e => setPeriod(e.target.value)}>
          <option value="today">Today</option><option value="7">7 days</option><option value="30">30 days</option>
          <option value="90">90 days</option><option value="all">All readings</option>
        </select></label>
      </div>
    </div>
    <div className=${warning ? "notice warning" : "notice"}>
      ${latest ? "Latest reading · " + dateTime.format(new Date(latest.measured_at)) + " Zurich time" :
        room ? "No readings in this period." : html`<a href="#/settings">Connect your HomePod Shortcut</a> to see indoor readings.`}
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
      </div>`}
    <${Chart} title="Relative humidity (%)" timeline=${timeline} rooms=${chartRooms} field="humidity" target=${50} />
    <${Chart} title="Temperature (°C)" timeline=${timeline} rooms=${chartRooms} field="temperature" />
    ${latest && html`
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


function VentilationHistory({ events, onRefresh }) {
  return html`<section className="panel">
    <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
      <h2 className="mb-0">Ventilation log</h2>
      <button type="button" className="btn btn-sm btn-outline-secondary" onClick=${onRefresh}>Refresh</button>
    </div>
    ${events && (events.length
      ? html`<ul className="list-group list-group-flush">${events.slice(0, 20).map(event => html`
          <li className="list-group-item px-0">
            <time dateTime=${event.aired_at}>${chartDateTime.format(new Date(event.aired_at))}</time>
          </li>`)}
        </ul>`
      : html`<p className="muted mb-0">No ventilation logged yet. <a href="#/settings">Set up the Apple Shortcut</a>.</p>`)}
  </section>`;
}

const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");

function ShortcutSettings({ user, report }) {
  const [uploadKey, setUploadKey] = useState("");
  const [changingKey, changeKey] = useAction(report);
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
    <h2>Apple Shortcuts</h2>
    <p>Use <strong>Get Contents of URL</strong> with <code>POST</code> and the same <code>x-upload-key</code> header for each Shortcut.</p>
    <div className="d-flex flex-wrap gap-2 mb-2">
      <button className="btn btn-primary" type="button" disabled=${changingKey} onClick=${generate}>Generate or replace key</button>
      <button className="btn btn-outline-secondary" type="button" disabled=${changingKey} onClick=${revoke}>Revoke key</button>
    </div>
    <output>${uploadKey}</output>
    <p className="muted mt-2">Keep this key private. If you replace it, update the header in every connected Shortcut.</p>
    <div className="row g-4">
      <div className="col-md-6 col-lg-4">
        <h3>HomePod readings</h3>
        <label>HomePod upload URL <input className="form-control" value=${uploadUrl} readOnly /></label>
        <p className="muted mt-2 mb-0">Set Request Body to <strong>File</strong>, use your HomePod CSV as the file, and add <code>Content-Type: text/csv</code>. To get an airing notification, show the response’s <code>message</code> when <code>remind</code> is true.</p>
      </div>
      <div className="col-md-6 col-lg-4">
        <h3>Log ventilation</h3>
        <label>Ventilation URL <input className="form-control" value=${ventilationUrl} readOnly /></label>
        <p className="muted mt-2 mb-0">Leave the JSON request body empty. Run the Shortcut when you open the windows and check the <a href="#/climate">Ventilation log</a>.</p>
      </div>
      <div className="col-md-6 col-lg-4">
        <h3>Vacuum before and after stays</h3>
        <label>Vacuum check URL <input className="form-control" value=${vacuumCheckUrl} readOnly /></label>
        <p className="muted mt-2">Leave the JSON body empty. If <code>clean</code> is true, save the <code>id</code> and run your vacuum Shortcut. The <code>phase</code> says <code>before</code> or <code>after</code>.</p>
        <label>Vacuum confirm URL <input className="form-control" value=${vacuumConfirmUrl} readOnly /></label>
        <p className="muted mt-2 mb-0">After cleaning succeeds, send the saved <code>id</code> in a JSON field named <code>id</code>. Before- and after-stay jobs are confirmed separately.</p>
      </div>
    </div>
  </section>`;
}


const defaultPricing = {
  monthly_rent: 200000, summer_rate: 25000, winter_rate: 35000,
  ev_distance_km: 111.9, ev_summer_kwh_per_100km: 19, ev_winter_kwh_per_100km: 23, ev_chf_per_kwh: .30,
};
const routeMap = "https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=47.19155%2C8.68597%3B46.86936%2C9.88076";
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
const forecastDays = 16;

function forecastLabel(code) {
  if (code == null) return "Conditions unavailable";
  if (code === 0) return "Clear";
  if (code === 1) return "Mostly clear";
  if (code === 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 95) return "Thunderstorms";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "Snow";
  if ([56, 57, 66, 67].includes(code)) return "Freezing rain";
  if (code >= 80) return "Rain showers";
  return code < 60 ? "Drizzle" : "Rain";
}

async function fetchTripForecast(stay, signal) {
  const query = new URLSearchParams({
    latitude: "46.86936", longitude: "9.88076", timezone: zone, forecast_days: String(forecastDays),
    daily: "weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max",
  });
  const response = await fetch("https://api.open-meteo.com/v1/forecast?" + query, { signal });
  if (!response.ok) throw Error("Klosters weather is temporarily unavailable.");
  const { daily } = await response.json();
  return daily.time.flatMap((day, index) => {
    if (day < stay.check_in || day > stay.check_out || nightsBetween(stay.check_in, day) >= 3) return [];
    const low = daily.temperature_2m_min[index], high = daily.temperature_2m_max[index];
    if (!Number.isFinite(low) || !Number.isFinite(high)) return [];
    return [{ day, low, high, condition: forecastLabel(daily.weather_code[index]), rain: daily.precipitation_probability_max[index] }];
  });
}

function TripForecast({ stay }) {
  const inRange = nightsBetween(today, stay.check_in) < forecastDays;
  const forecast = useQuery(async signal => {
    if (!inRange) return { days: [] };
    try { return { days: await fetchTripForecast(stay, signal) }; }
    catch { return { error: "Klosters weather is temporarily unavailable." }; }
  }, [stay.check_in, stay.check_out], () => {}, null);
  return html`<section className="panel">
    <h2>Klosters forecast</h2>
    ${!forecast && html`<p className="muted mb-0">Loading the forecast…</p>`}
    ${forecast?.error && html`<p className="muted mb-0">${forecast.error}</p>`}
    ${forecast?.days?.length === 0 && html`<p className="muted mb-0">
      ${inRange ? "There’s no forecast for the trip dates yet." : "Your check-in is beyond the 16-day forecast window."}
    </p>`}
    ${forecast?.days?.length > 0 && html`<div className="grid">
      ${forecast.days.map(day => html`<${Metric} key=${day.day} label=${stayDateFormat.format(dateTimeUtc(day.day))}
        value=${day.low + " to " + day.high + " °C"}
        detail=${day.condition + (day.rain == null ? "" : " · " + day.rain + "% chance of precipitation")} />`)}
    </div>`}
    <a href="https://open-meteo.com/" className="muted">Forecast by Open-Meteo</a>
  </section>`;
}

function TripMenu({ stay, nights, report }) {
  const [busy, run] = useAction(report);
  const [menu, setMenu] = useState(null);
  const [message, setMessage] = useState("");
  function generate(event) {
    event.preventDefault();
    const guests = Number(new FormData(event.currentTarget).get("guests"));
    run(async () => {
      setMessage("");
      const { session } = check(await db.auth.getSession());
      if (!session) throw Error("Sign in again to plan meals.");
      const response = await fetch(url + "/functions/v1/trip-menu", {
        method: "POST",
        headers: { apikey: publishableKey, Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
        body: JSON.stringify({ stayId: stay.id, guests }),
      });
      const result = await response.json();
      if (!response.ok) {
        setMessage(result.error || "Could not generate a menu.");
        return;
      }
      setMenu({ ...result, guests });
    });
  }
  return html`<section className="panel">
    <h2>Meal plan and shopping list</h2>
    <p className="muted">GPT can plan breakfast, lunch and dinner using your <a href="#/settings">favourite meals</a>. The plan starts on check-in and covers up to 31 nights.</p>
    <form className="form-grid" onSubmit=${generate}>
      <label>People <input className="form-control" name="guests" type="number" min="1" max="16" defaultValue="1" required /></label>
      <button className="btn btn-primary" disabled=${busy}>${busy ? "Planning meals…" : "Generate meal plan"}</button>
    </form>
    ${message && html`<p className="notice mb-0" role="status">${message}</p>`}
    ${menu && html`
      <h3 className="mt-4">Menu for ${menu.guests} ${menu.guests === 1 ? "person" : "people"}</h3>
      <div className="table-responsive"><table className="table table-hover align-middle">
        <thead><tr><th scope="col">Date</th><th scope="col">Breakfast</th><th scope="col">Lunch</th><th scope="col">Dinner</th></tr></thead>
        <tbody>${menu.days.map((day, index) => html`<tr key=${index}>
          <th scope="row">${stayDateFormat.format(dateTimeUtc(stay.check_in) + index * dayMs)}</th>
          <td>${day.breakfast}</td><td>${day.lunch}</td><td>${day.dinner}</td>
        </tr>`)}</tbody>
      </table></div>
      ${nights > menu.days.length && html`<p className="muted mt-2">Showing the first ${menu.days.length} nights of this stay.</p>`}
      <h3 className="mt-4">Shopping list</h3>
      <div className="grid">${menu.shopping.map((group, index) => html`<div className="metric" key=${index}>
        <h4 className="fs-6">${group.section}</h4>
        <ul className="mb-0 ps-3">${group.items.map((item, itemIndex) => html`<li key=${itemIndex}>${item.quantity} ${item.name}</li>`)}</ul>
      </div>`)}</div>`}
  </section>`;
}

function UpcomingTrip({ revision, report }) {
  const next = useQuery(async signal => {
    const data = check(await db.from("apartment_stays").select("id,check_in,check_out")
      .gte("check_in", today).order("check_in").order("id").limit(1).abortSignal(signal).maybeSingle());
    return { stay: data };
  }, [revision], report, null);
  const stay = next?.stay;
  if (!next) return html`<div className="panel muted">Checking upcoming stays…</div>`;
  if (!stay) return html`<section className="panel">
    <h2>No upcoming stay</h2><p className="mb-0"><a href="#/stays">Add a stay</a> to see your trip here.</p>
  </section>`;
  const nights = nightsBetween(stay.check_in, stay.check_out);
  return html`
    <section className="panel">
      <h2>Next stay in Klosters</h2>
      <div className="grid">
        <${Metric} label="Check-in" value=${stayDateFormat.format(dateTimeUtc(stay.check_in))} />
        <${Metric} label="Check-out" value=${stayDateFormat.format(dateTimeUtc(stay.check_out))} />
        <${Metric} label="Nights" value=${nights} />
      </div>
    </section>
    <${TripForecast} key=${stay.id} stay=${stay} />
    <${TripMenu} key=${stay.id + "-menu"} stay=${stay} nights=${nights} report=${report} />`;
}

function FavouriteMeals({ user, report }) {
  const [busy, run] = useAction(report);
  const meals = useQuery(async signal => {
    const data = check(await db.from("trip_preferences").select("favourite_meals").eq("user_id", user.id).abortSignal(signal).maybeSingle());
    return data?.favourite_meals ?? [];
  }, [user.id], report, null);
  function save(event) {
    event.preventDefault();
    const input = event.currentTarget.elements.meals.value;
    run(async () => {
      const favourite_meals = [...new Set(input.split(/\r?\n/).map(meal => meal.trim()).filter(Boolean))];
      if (favourite_meals.length > 30 || favourite_meals.some(meal => meal.length > 100)) {
        throw Error("Enter up to 30 meals, with up to 100 characters per meal.");
      }
      check(await db.from("trip_preferences").upsert({ user_id: user.id, favourite_meals }));
      report("Favourite meals saved.");
    });
  }
  return html`<section className="panel">
    <h2>Favourite meals</h2>
    <p className="muted">Enter one meal per line. The trip planner uses them as suggestions when you generate a menu.</p>
    ${meals && html`<form onSubmit=${save}>
      <label>Meals <textarea className="form-control" name="meals" rows="4" maxLength="3030"
        placeholder="Rösti with fried eggs" defaultValue=${meals.join("\n")} disabled=${busy}></textarea></label>
      <button className="btn btn-primary mt-2" disabled=${busy}>Save favourite meals</button>
    </form>`}
  </section>`;
}

async function calendarAction(action, values = {}, signal) {
  const { session } = check(await db.auth.getSession());
  if (!session) throw Error("Sign in again to manage calendar sync.");
  const response = await fetch(url + "/functions/v1/calendar-sync", {
    method: "POST",
    headers: { apikey: publishableKey, Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...values }),
    signal,
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Calendar sync is unavailable.");
  return result;
}

function CalendarSettings({ report, onSync }) {
  const [status, setStatus] = useState(null);
  const [busy, run] = useAction(report);
  useEffect(() => {
    const controller = new AbortController();
    calendarAction("status", {}, controller.signal).then(result => {
      if (!controller.signal.aborted) setStatus(result);
    }).catch(error => {
      if (!controller.signal.aborted) report(error.message);
    });
    return () => controller.abort();
  }, []);
  function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const feedUrl = form.elements.ical.value.trim();
    run(async () => {
      const result = await calendarAction("save", { feedUrl });
      form.reset();
      setStatus(result);
      onSync();
    });
  }
  function syncNow() {
    run(async () => {
      setStatus(await calendarAction("sync"));
      onSync();
    });
  }
  function disconnect() {
    run(async () => setStatus(await calendarAction("disconnect")));
  }
  const summary = status?.last_summary;
  return html`<section className="panel">
    <h2>Google Calendar sync</h2>
    <p className="muted">Paste the <strong>Secret address in iCal format</strong> from your dedicated Klosters calendar. Use all-day events, ending on the last night of each trip. The app adds upcoming stays and checks for changes every 15 minutes.</p>
    <form className="form-grid" onSubmit=${save}>
      <label>Secret iCal link <input className="form-control" name="ical" type="password" inputMode="url"
        placeholder="https://calendar.google.com/calendar/ical/…" autoComplete="off" maxLength="2048" required /></label>
      <button className="btn btn-primary" disabled=${busy}>${status?.connected ? "Replace link and sync" : "Save link and sync"}</button>
    </form>
    ${status?.connected && html`
      <p className="mt-3 mb-1" role="status">${status.synced_at ? "Last successful sync · " + dateTime.format(new Date(status.synced_at)) + " Zurich time" : "Link saved."}</p>
      ${summary && html`<p className="muted mb-2">${summary.added} added · ${summary.updated} updated · ${summary.skipped} skipped</p>`}
      ${status.last_error && html`<p className="notice warning" role="status">${status.last_error}</p>`}
      <div className="d-flex flex-wrap gap-2">
        <button type="button" className="btn btn-outline-secondary" disabled=${busy} onClick=${syncNow}>Sync now</button>
        <button type="button" className="btn btn-outline-secondary" disabled=${busy} onClick=${disconnect}>Disconnect calendar</button>
      </div>
      <p className="muted mt-2 mb-0">If you cancel a trip, remove it from Google Calendar first, then remove the stay from the journal. Disconnecting preserves added stays.</p>`}
  </section>`;
}
const isSummerMonth = monthNumber => monthNumber >= 6 && monthNumber <= 10;

function stayNightsInMonth(stay, monthStart, monthEnd) {
  const start = stay.check_in > monthStart ? stay.check_in : monthStart;
  const end = stay.check_out < monthEnd ? stay.check_out : monthEnd;
  return Math.max(0, nightsBetween(start, end));
}

function stayComparison(stays, month, pricing) {
  const monthStart = month + "-01";
  const monthEnd = nextMonth(month);
  const nights = stays.reduce((sum, stay) => sum + stayNightsInMonth(stay, monthStart, monthEnd), 0);
  const summer = isSummerMonth(Number(month.slice(5)));
  const rate = summer ? pricing.summer_rate : pricing.winter_rate;
  const estimate = nights * rate;
  return { nights, rate, summer, estimate, difference: estimate - pricing.monthly_rent, ratio: estimate / pricing.monthly_rent };
}

function YearButtons({ year, onChange }) {
  const changeYear = offset => onChange(String(Number(year) + offset).padStart(4, "0"));
  return html`<div className="btn-group btn-group-sm" role="group" aria-label="Comparison year">
    <button type="button" className="btn btn-outline-secondary" disabled=${year === "0001"} onClick=${() => changeYear(-1)}>Previous year</button>
    <button type="button" className="btn btn-outline-secondary" disabled=${year === "9998"} onClick=${() => changeYear(1)}>Next year</button>
  </div>`;
}

function AnnualComparison({ months, year, month, setMonth }) {
  const maxRatio = Math.max(1.25, ...months.map(entry => entry.ratio));
  return html`<figure className="annual-comparison my-4" aria-labelledby="annual-comparison-title">
    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
      <h3 id="annual-comparison-title" className="mb-0">${year} cost comparison</h3>
      <${YearButtons} year=${year} onChange=${next => setMonth(next + month.slice(4))} />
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

function useYearStays(year, revision, report) {
  const start = year + "-01-01";
  const end = String(Number(year) + 1).padStart(4, "0") + "-01-01";
  return useQuery(signal => pages(() => db.from("apartment_stays")
    .select("id,check_in,check_out,calendar_event_id").lt("check_in", end).gte("check_out", start)
    .order("check_in", { ascending: false }).order("id"), signal), [year, revision], report, null);
}

function StayComparison({ user, report, pricing, revision, onChange }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [draft, setDraft] = useState(emptyStay);
  const [busy, run] = useAction(report);
  const monthStart = month + "-01";
  const monthEnd = nextMonth(month);
  const year = month.slice(0, 4);
  const yearStays = useYearStays(year, revision, report);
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
      onChange();
      report(draft.id ? "Stay updated." : "Stay saved.");
    });
  }
  function remove(stay) {
    if (!confirm("Remove this stay?")) return;
    run(async () => {
      check(await db.from("apartment_stays").delete().eq("id", stay.id).eq("user_id", user.id).select("id").single());
      if (draft.id === stay.id) setDraft(emptyStay);
      onChange();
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
            <td>${stayDateFormat.format(dateTimeUtc(stay.check_in))} – ${stayDateFormat.format(dateTimeUtc(stay.check_out))}
              ${stay.calendar_event_id && html`<small className="d-block muted">Google Calendar</small>`}</td>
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

function drivingMonths(stays, year, pricing) {
  const months = Array.from({ length: 12 }, (_, index) => ({
    date: dateTimeUtc(year + "-" + String(index + 1).padStart(2, "0") + "-01"), legs: 0,
  }));
  for (const { check_in, check_out } of stays) {
    for (const date of [check_in, check_out]) {
      if (date.slice(0, 4) === year) months[Number(date.slice(5, 7)) - 1].legs++;
    }
  }
  return months.map(({ date, legs }, index) => {
    const summer = isSummerMonth(index + 1);
    const consumption = summer ? pricing.ev_summer_kwh_per_100km : pricing.ev_winter_kwh_per_100km;
    const distance = legs * pricing.ev_distance_km;
    const energy = distance * consumption / 100;
    return { date, legs, distance, energy, cost: energy * pricing.ev_chf_per_kwh };
  });
}

const drivingQuantity = new Intl.NumberFormat("en-CH", { maximumFractionDigits: 1 });

function CarExpenses({ pricing, revision, report }) {
  const [year, setYear] = useState(today.slice(0, 4));
  const stays = useYearStays(year, revision, report);
  const months = pricing && stays && drivingMonths(stays, year, pricing);
  const total = key => months.reduce((sum, month) => sum + month[key], 0);
  return html`<section className="panel" aria-labelledby="car-costs-title">
    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
      <div>
        <h2 className="mb-1" id="car-costs-title">${year} charging costs</h2>
        <p className="muted mb-0">Škoda Enyaq · Samstagern to Klosters Platz</p>
      </div>
      <${YearButtons} year=${year} onChange=${setYear} />
    </div>
    ${months && html`
      <div className="grid">
        <${Metric} label="Driving distance" value=${drivingQuantity.format(total("distance")) + " km"} detail=${total("legs") + " one-way drives"} />
        <${Metric} label="Estimated energy" value=${drivingQuantity.format(total("energy")) + " kWh"} />
        <${Metric} label="Estimated charging cost" value=${chf.format(total("cost"))} />
      </div>
      <div className="table-responsive"><table className="table table-hover align-middle">
        <thead><tr><th scope="col">Month</th><th scope="col">One-way drives</th><th scope="col">Distance (km)</th><th scope="col">Energy (kWh)</th><th scope="col">Charging cost</th></tr></thead>
        <tbody>${months.map(row => html`<tr key=${row.date}>
          <th scope="row">${longMonth.format(row.date)}</th><td>${row.legs}</td><td>${drivingQuantity.format(row.distance)}</td>
          <td>${drivingQuantity.format(row.energy)}</td><td>${chf.format(row.cost)}</td>
        </tr>`)}</tbody>
      </table></div>`}
    <p className="muted mt-3 mb-0">Each saved stay counts one drive on check-in and one on check-out. Each drive uses the seasonal rate for its date. <a href="#/settings">Edit charging assumptions</a></p>
  </section>`;
}

const stayPricingFields = [
  ["monthly_rent", "Monthly apartment cost (CHF)", .01, 21474836.47, .01, 100],
  ["summer_rate", "June–October per night (CHF)", .01, 21474836.47, .01, 100],
  ["winter_rate", "November–May per night (CHF)", .01, 21474836.47, .01, 100],
];
const carPricingFields = [
  ["ev_distance_km", "One-way distance (km)", .01, 10000, .01, 1],
  ["ev_summer_kwh_per_100km", "June–October (kWh/100 km)", .01, 999.99, .01, 1],
  ["ev_winter_kwh_per_100km", "November–May (kWh/100 km)", .01, 999.99, .01, 1],
  ["ev_chf_per_kwh", "Electricity price (CHF/kWh)", 0, 99.9999, .0001, 1],
];

function PriceSettings({ user, pricing, report, onSave, fields, title, description }) {
  const [busy, run] = useAction(report);
  function save(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    run(async () => {
      const rates = Object.fromEntries(fields.map(([name, label, min, max, , scale]) => {
        const raw = values.get(name);
        const value = Number(raw);
        if (raw == null || raw === "" || !Number.isFinite(value) || value < min || value > max) throw Error("Check the value for " + label + ".");
        return [name, scale === 100 ? Math.round(value * scale) : value];
      }));
      check(await db.from("apartment_pricing").upsert({ user_id: user.id, ...rates }));
      onSave();
      report("Settings saved.");
    });
  }
  return html`<section className="panel">
    <h2>${title}</h2>
    <p className="muted">${description}</p>
    ${pricing && html`<form className="form-grid" key=${fields.map(([name]) => pricing[name]).join(":")} onSubmit=${save}>
      ${fields.map(([name, label, min, max, step, scale]) => html`<label key=${name}>${label}
        <input className="form-control" name=${name} type="number" inputMode="decimal" min=${min}
          max=${max} step=${step} defaultValue=${pricing[name] / scale} required />
      </label>`)}
      <button className="btn btn-primary" disabled=${busy}>Save rates</button>
    </form>`}
  </section>`;
}

function Dashboard({ route, user, report }) {
  const [stayRevision, refreshStays] = useState(0);
  const [pricingRevision, refreshPricing] = useState(0);
  const [climateRevision, refreshClimate] = useState(0);
  const reloadClimate = () => refreshClimate(value => value + 1);
  const overview = route === "dashboard";
  const showClimate = overview || route === "climate";
  const ventilationEvents = useQuery(signal => showClimate
    ? pages(() => db.from("ventilation_events").select("id,aired_at").order("aired_at", { ascending: false }).order("id"), signal)
    : Promise.resolve(null), [showClimate, climateRevision], report, null, true);
  const pricing = useQuery(async signal => check(await db.from("apartment_pricing")
    .select(Object.keys(defaultPricing).join(",")).eq("user_id", user.id).abortSignal(signal).maybeSingle()) ?? defaultPricing,
  [user.id, pricingRevision], report, null, true);
  const pricingSaved = () => refreshPricing(value => value + 1);
  const [title, description] = routes.get(route);
  return html`<div className="journal-layout">
    <nav className="nav nav-pills flex-wrap gap-1 top-nav" aria-label="Apartment journal">
      ${Array.from(routes, ([name, [label]]) => html`<a key=${name} className="nav-link" href=${"#/" + name} aria-current=${route === name ? "page" : undefined}>${label}</a>`)}
    </nav>
    <div>
      <div className="page-intro"><h1 className="mb-1">${title}</h1><p className="mb-0">${description}</p></div>
      <div hidden=${!showClimate}>
        <${Climate} active=${showClimate} report=${report} events=${ventilationEvents} refreshRevision=${climateRevision} onRefresh=${reloadClimate} />
        ${showClimate && html`<${VentilationHistory} events=${ventilationEvents} onRefresh=${reloadClimate} />`}
      </div>
      <div hidden=${!overview && route !== "stays"}>
        <${StayComparison} user=${user} report=${report} pricing=${pricing} revision=${stayRevision}
          onChange=${() => refreshStays(value => value + 1)} />
      </div>
      ${route === "car" && html`<${CarExpenses} pricing=${pricing} revision=${stayRevision} report=${report} />`}
      ${route === "trip" && html`<${UpcomingTrip} revision=${stayRevision} report=${report} />`}
      <div hidden=${route !== "settings"}>
        <${PriceSettings} title="Stay comparison rates" description="Use a nightly estimate for a hotel room or a comparable Airbnb in Klosters."
          user=${user} report=${report} pricing=${pricing} onSave=${pricingSaved} fields=${stayPricingFields} />
        <${PriceSettings} title="EV charging assumptions" description=${html`<a href=${routeMap} target="_blank" rel="noopener noreferrer">Samstagern station to Klosters Platz</a> is about 111.9 km by road.`}
          user=${user} report=${report} pricing=${pricing} onSave=${pricingSaved} fields=${carPricingFields} />
        <${ShortcutSettings} user=${user} report=${report} />
        <${FavouriteMeals} user=${user} report=${report} />
        ${route === "settings" && html`<${CalendarSettings} report=${report} onSync=${() => refreshStays(value => value + 1)} />`}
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
