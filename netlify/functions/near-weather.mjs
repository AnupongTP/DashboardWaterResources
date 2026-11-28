const CORS_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Accept',
  'Access-Control-Max-Age': '86400'
});

const CACHE_HEADERS = Object.freeze({
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=3600',
  'Netlify-CDN-Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=600',
  'Netlify-Vary': 'query=lat|lng'
});

const NO_STORE = Object.freeze({
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
});

const numOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const strOrNull = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

function json(payload, status, extraHeaders) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, ...extraHeaders }
  });
}

function parseGridCoord(raw, min, max) {
  if (raw == null || String(raw).trim() === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return (Math.round(n / 0.05) * 0.05).toFixed(2);
}

function normalizeForecast(raw) {
  const cur = (raw && raw.current) || {};
  const forecastList = Array.isArray(raw && raw.forecast && raw.forecast.forecastday)
    ? raw.forecast.forecastday.slice(0, 3)
    : [];
  const rawAlerts = Array.isArray(raw && raw.alerts && raw.alerts.alert)
    ? raw.alerts.alert
    : Array.isArray(raw && raw.alerts)
      ? raw.alerts
      : [];

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    current: {
      temp_c: numOrNull(cur.temp_c),
      humidity: numOrNull(cur.humidity),
      wind_kph: numOrNull(cur.wind_kph),
      code: numOrNull(cur.condition && cur.condition.code)
    },
    days: forecastList.map((fd) => {
      const d = (fd && fd.day) || {};
      return {
        date: strOrNull(fd && fd.date),
        maxtemp_c: numOrNull(d.maxtemp_c),
        mintemp_c: numOrNull(d.mintemp_c),
        totalprecip_mm: numOrNull(d.totalprecip_mm),
        chance_of_rain: numOrNull(d.daily_chance_of_rain),
        avghumidity: numOrNull(d.avghumidity),
        maxwind_kph: numOrNull(d.maxwind_kph),
        code: numOrNull(d.condition && d.condition.code)
      };
    }),
    alerts: rawAlerts.map((a) => ({
      headline: strOrNull(a && a.headline),
      event: strOrNull(a && a.event),
      effective: strOrNull(a && a.effective),
      expires: strOrNull(a && a.expires)
    }))
  };
}

export default async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { ...CORS_HEADERS, Allow: 'GET, HEAD, OPTIONS' }
    });
  }

  const reqUrl = new URL(request.url);
  const qLat = parseGridCoord(reqUrl.searchParams.get('lat'), 18.6, 20.0);
  const qLng = parseGridCoord(reqUrl.searchParams.get('lng'), 99.5, 100.7);
  if (!qLat || !qLng) {
    return json({ ok: false, error: 'invalid_location' }, 400, NO_STORE);
  }

  const apiKey = process.env.WEATHERAPI_KEY;
  if (!apiKey) {
    return json({ ok: false }, 502, NO_STORE);
  }

  const upstream = new URL('https://api.weatherapi.com/v1/forecast.json');
  upstream.searchParams.set('key', apiKey);
  upstream.searchParams.set('q', `${qLat},${qLng}`);
  upstream.searchParams.set('days', '3');
  upstream.searchParams.set('alerts', 'yes');
  upstream.searchParams.set('aqi', 'no');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(upstream.toString(), { signal: controller.signal });
    if (!res.ok) {
      console.warn('near-weather upstream error', res.status);
      return json({ ok: false }, 502, NO_STORE);
    }
    const raw = await res.json();
    if (request.method === 'HEAD') {
      return new Response(null, { status: 200, headers: { ...CORS_HEADERS, ...CACHE_HEADERS } });
    }
    return json(normalizeForecast(raw), 200, CACHE_HEADERS);
  } catch (err) {
    console.warn('near-weather upstream failed', err && err.name ? err.name : 'error');
    return json({ ok: false }, 502, NO_STORE);
  } finally {
    clearTimeout(timer);
  }
};
