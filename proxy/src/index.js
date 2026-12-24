/**
 * Stands between the BandMap app and Geoapify, so that the API key stays here and never reaches
 * a phone. Only the three requests the app makes are let through, rebuilt from checked values;
 * nothing about the caller is passed on or stored.
 */
const UPSTREAM = 'https://api.geoapify.com';
const MAX_POINTS = 1000;
const MAX_BODY_BYTES = 200_000;

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

const inRange = (value, limit) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;

/** A number from the query, or null when it is missing or out of range. */
function coordinate(params, name, limit) {
  const text = params.get(name);
  if (!text) return null;
  const value = Number(text);
  return inRange(value, limit) ? value : null;
}

function common(params, out) {
  const lang = params.get('lang');
  if (lang && /^[a-z]{2}$/.test(lang)) out.set('lang', lang);
  const limit = Number(params.get('limit'));
  out.set('limit', String(Number.isInteger(limit) && limit >= 1 && limit <= 10 ? limit : 5));
  out.set('format', 'json');
}

/**
 * What one caller is counted by. An IPv6 user usually has a whole /64 (the first four groups) and
 * could otherwise get a fresh allowance with every address in it.
 */
function clientKey(address) {
  if (!address.includes(':')) return address;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if (mapped) return mapped[1];
  const [head, tail] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  // "::" stands for as many zero groups as are missing.
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array(zeros).fill('0'), ...right].slice(0, 4);
  return `${groups.map((g) => (parseInt(g, 16) || 0).toString(16)).join(':')}::/64`;
}

/** Each returns { path, params, body?, credits }, or null when the request is not one the app makes. */
const ROUTES = {
  'GET /v1/geocode/autocomplete': (params) => {
    const text = (params.get('text') ?? '').trim();
    if (!text || text.length > 200) return null;
    const out = new URLSearchParams({ text });
    const bias = /^proximity:(-?\d{1,3}(?:\.\d+)?),(-?\d{1,2}(?:\.\d+)?)$/.exec(params.get('bias') ?? '');
    if (bias && inRange(Number(bias[1]), 180) && inRange(Number(bias[2]), 90)) out.set('bias', bias[0]);
    common(params, out);
    return { path: '/v1/geocode/autocomplete', params: out, credits: 1 };
  },
  'GET /v1/geocode/reverse': (params) => {
    const lat = coordinate(params, 'lat', 90);
    const lon = coordinate(params, 'lon', 180);
    if (lat === null || lon === null) return null;
    const out = new URLSearchParams({ lat: String(lat), lon: String(lon) });
    common(params, out);
    return { path: '/v1/geocode/reverse', params: out, credits: 1 };
  },
  'POST /v1/mapmatching': (_params, body) => {
    const points = body?.waypoints;
    if (!Array.isArray(points) || points.length < 2 || points.length > MAX_POINTS) return null;
    const waypoints = [];
    for (const point of points) {
      const [lng, lat] = Array.isArray(point?.location) ? point.location : [];
      if (!inRange(lng, 180) || !inRange(lat, 90)) return null;
      waypoints.push({ location: [lng, lat] });
    }
    return { path: '/v1/mapmatching', params: new URLSearchParams(), body: { mode: 'drive', waypoints }, credits: Math.ceil(points.length / 100) };
  },
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // For checking the installation in a browser.
    if (request.method === 'GET' && url.pathname === '/') {
      return json(200, { service: 'BandMap proxy', key: env.GEOAPIFY_KEY ? 'set' : 'missing' });
    }
    const route = ROUTES[`${request.method} ${url.pathname}`];
    if (!route) return json(404, { error: 'not found' });
    if (!env.GEOAPIFY_KEY) return json(503, { error: 'GEOAPIFY_KEY is not set' });

    let body;
    if (request.method === 'POST') {
      if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY_BYTES) return json(413, { error: 'too large' });
      const text = await request.text();
      if (text.length > MAX_BODY_BYTES) return json(413, { error: 'too large' });
      try {
        body = JSON.parse(text);
      } catch {
        return json(400, { error: 'bad request' });
      }
    }
    const wanted = route(url.searchParams, body);
    if (!wanted) return json(400, { error: 'bad request' });

    const client = clientKey(request.headers.get('CF-Connecting-IP') ?? 'unknown');
    const { success } = await env.PER_CLIENT.limit({ key: client, delta: wanted.credits });
    if (!success) return json(429, { error: 'too many requests' });

    wanted.params.set('apiKey', env.GEOAPIFY_KEY.trim());
    let answer;
    try {
      answer = await fetch(`${UPSTREAM}${wanted.path}?${wanted.params}`, {
        method: request.method,
        ...(wanted.body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(wanted.body) } : {}),
      });
    } catch {
      return json(502, { error: 'service unreachable' });
    }
    // The service's own error text is dropped: it could repeat parts of the request.
    if (!answer.ok) return json(answer.status, { error: 'service refused the request' });
    return new Response(answer.body, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  },
};
