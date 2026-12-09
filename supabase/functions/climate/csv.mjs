function splitCsv(text, separator) {
  const rows = [];
  let row = [], field = "", quoted = false, closed = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (char === separator || char === "\n" || char === "\r") {
      row.push(field.trim());
      field = "";
      closed = false;
      if (char !== separator) {
        if (row.some(Boolean)) rows.push(row);
        row = [];
        if (char === "\r" && text[i + 1] === "\n") i++;
      }
    } else if (char === '"' && !field && !closed) quoted = true;
    else if (char !== '"' && !closed) field += char;
    else throw Error("Invalid CSV quoting.");
  }
  if (quoted) throw Error("Unclosed CSV quote.");
  row.push(field.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function number(value, suffix) {
  const cleaned = value?.replace(suffix, "").trim().replace(",", ".");
  return /^[+-]?\d+(\.\d+)?$/.test(cleaned ?? "") ? Number(cleaned) : NaN;
}

export function parseReadings(input) {
  const text = input.replace(/^\uFEFF/, "").trim();
  const firstLine = text.split(/\r?\n/, 1)[0];
  const separator = firstLine.includes(";") ? ";" : firstLine.includes("\t") ? "\t" : ",";
  const [header, ...rows] = splitCsv(text, separator);
  const names = (header ?? []).map(value => value.toLowerCase().replace(/[\s_%°-]/g, ""));
  const index = aliases => names.findIndex(name => aliases.includes(name));
  const time = index(["timestamp", "datetime", "measuredat", "zeitstempel", "date", "datum"]);
  const temp = index(["temperature", "temperaturec", "tempc", "temp", "temperatur", "temperaturc"]);
  const rh = index(["humidity", "relativehumidity", "humidityrh", "rh", "luftfeuchtigkeit", "feuchtigkeit"]);
  const room = index(["room", "sensor", "raum", "device"]);
  if ([time, temp, rh].includes(-1)) throw Error("Expected timestamp, temperature and humidity column headers.");
  if (!rows.length || rows.length > 2000) throw Error("Upload between 1 and 2,000 data rows at a time.");

  const unique = new Map();
  rows.forEach((row, i) => {
    if (row.length !== header.length) throw Error(`Data row ${i + 1} has the wrong number of columns.`);
    const timestamp = row[time];
    const format = /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i;
    const date = format.exec(timestamp)?.[1];
    const validDay = date && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
    const instant = Date.parse(timestamp);
    const temperature = number(row[temp], /(?:°\s*)?C$/i);
    const humidity = number(row[rh], /%$/);
    const label = row[room] || "Apartment";
    if (!validDay || !Number.isFinite(instant) || instant > Date.now() + 300000 ||
        !(temperature >= -40 && temperature <= 85) || !(humidity >= 0 && humidity <= 100) || label.length > 100) {
      throw Error(`Invalid reading at data row ${i + 1}. Use an ISO 8601 timestamp with timezone, Celsius and humidity from 0 to 100%.`);
    }
    const measured_at = new Date(instant).toISOString();
    unique.set(JSON.stringify([label, measured_at]), { room: label, measured_at, temperature, humidity });
  });
  return [...unique.values()];
}
