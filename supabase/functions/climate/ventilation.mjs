const maxReadingAge = 2 * 60 * 60 * 1000;
const dryingMargin = 1; // hPa, to avoid acting on small differences in estimated moisture

function vapourPressure(temperature, humidity) {
  return 6.112 * Math.exp(17.67 * temperature / (temperature + 243.5)) * humidity / 100;
}

export function ventilationAdvice(reading, now = Date.now()) {
  if (now - Date.parse(reading.measured_at) > maxReadingAge) {
    return { remind: false, message: "The latest reading is more than two hours old." };
  }
  if (reading.humidity <= 50) {
    return { remind: false, message: "Indoor humidity is at or below 50%. No extra airing is needed for humidity control." };
  }
  if (reading.outdoor_temperature == null || reading.outdoor_humidity == null) {
    return { remind: false, message: "Indoor humidity is above 50%. Klosters weather is unavailable, so the app can’t tell whether airing would help it dry." };
  }
  const indoor = vapourPressure(reading.temperature, reading.humidity);
  const outdoor = vapourPressure(reading.outdoor_temperature, reading.outdoor_humidity);
  if (indoor - outdoor >= dryingMargin) {
    return { remind: true, message: "Outdoor air contains less moisture. If someone is there, open the windows wide briefly." };
  }
  return { remind: false, message: "Indoor humidity is above 50%. The outdoor air isn’t dry enough to help much. Wait for drier air before airing to reduce humidity." };
}
