const hourMs = 3600000;
const day = date => new Date(date).toISOString().slice(0, 10);
const readingHour = timestamp => Math.floor(Date.parse(timestamp) / hourMs) * 3600;
const forecastEndpoint = "https://api.open-meteo.com/v1/forecast";
const archiveEndpoint = "https://archive-api.open-meteo.com/v1/archive";

export async function addKlostersWeather(readings, now = Date.now()) {
  const cutoff = day(now - 7 * 24 * hourMs);
  const windows = new Map();
  const hours = new Set();
  for (const { measured_at } of readings) {
    const hour = readingHour(measured_at);
    hours.add(hour);
    const date = day(hour * 1000);
    if (date < "1940-01-01") continue;
    const key = date >= cutoff ? "recent" : date.slice(0, 7);
    const window = windows.get(key);
    if (window) {
      if (date < window.start) window.start = date;
      if (date > window.end) window.end = date;
    } else {
      windows.set(key, { start: date, end: date, endpoint: key === "recent" ? forecastEndpoint : archiveEndpoint });
    }
  }

  const weather = new Map();
  const signal = AbortSignal.timeout(5000);
  const requests = [...windows.values()].sort((a, b) => b.end.localeCompare(a.end));
  for (let start = 0; start < requests.length && !signal.aborted; start += 4) {
    await Promise.all(requests.slice(start, start + 4).map(async ({ start, end, endpoint }) => {
      try {
        const url = new URL(endpoint);
        url.search = new URLSearchParams({
          latitude: "46.86936",
          longitude: "9.88076",
          start_date: start,
          end_date: end,
          timezone: "GMT",
          timeformat: "unixtime",
          hourly: "temperature_2m,relative_humidity_2m",
        }).toString();
        const response = await fetch(url, { signal });
        if (!response.ok) throw Error("HTTP " + response.status);
        const { hourly } = await response.json();
        const { time, temperature_2m, relative_humidity_2m } = hourly;
        time.forEach((hour, index) => {
          if (!hours.has(hour)) return;
          const temperature = temperature_2m[index];
          const humidity = relative_humidity_2m[index];
          if (Number.isFinite(temperature) && temperature >= -100 && temperature <= 100 &&
              Number.isFinite(humidity) && humidity >= 0 && humidity <= 100) {
            weather.set(hour, { outdoor_temperature: temperature, outdoor_humidity: humidity });
          }
        });
      } catch (error) {
        console.warn("Open-Meteo weather lookup failed:", error.message);
      }
    }));
  }

  return readings.map(reading => ({
    ...reading,
    outdoor_temperature: null,
    outdoor_humidity: null,
    ...weather.get(readingHour(reading.measured_at)),
  }));
}
