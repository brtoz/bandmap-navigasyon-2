import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import worker from '../src/index.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function setup({ allowed = true, status = 200, body = '{"results":[]}' } = {}) {
  const sent = [];
  const counted = [];
  globalThis.fetch = async (url, init = {}) => {
    sent.push({ url: new URL(url), ...init });
    return new Response(body, { status });
  };
  const env = { GEOAPIFY_KEY: 'gizli', PER_CLIENT: { limit: async (o) => { counted.push(o); return { success: allowed }; } } };
  const call = (path, init) => worker.fetch(new Request(`https://p.example${path}`, init), env);
  return { sent, counted, env, call };
}
const post = (body) => ({ method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
const points = (n) => Array.from({ length: n }, (_, i) => ({ location: [30 + i * 1e-4, 38] }));

test('adds the key to a search and passes only known parameters', async () => {
  const { sent, counted, call } = setup();
  const r = await call('/v1/geocode/autocomplete?text=Galata%20Kulesi&limit=8&bias=proximity:28.97,41.03&lang=tr&format=xml&apiKey=baska&x=1', { headers: { 'CF-Connecting-IP': '1.2.3.4', Cookie: 'c' } });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.fromEntries(sent[0].url.searchParams), { text: 'Galata Kulesi', bias: 'proximity:28.97,41.03', lang: 'tr', limit: '8', format: 'json', apiKey: 'gizli' });
  assert.equal(sent[0].url.origin, 'https://api.geoapify.com');
  assert.equal(sent[0].headers, undefined);
  assert.deepEqual(counted, [{ key: '1.2.3.4', delta: 1 }]);
});

test('counts all addresses of one IPv6 network together', async () => {
  const { counted, call } = setup();
  const key = async (ip) => {
    await call('/v1/geocode/autocomplete?text=a', { headers: { 'CF-Connecting-IP': ip } });
    return counted.at(-1).key;
  };
  for (const ip of ['2001:db8:0:12::1', '2001:0DB8:0000:0012:ffff:1:2:3', '2001:db8::12:a:b:c:d']) assert.equal(await key(ip), '2001:db8:0:12::/64');
  assert.equal(await key('2001:db8:0:13::1'), '2001:db8:0:13::/64');
  assert.equal(await key('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(await key('::1'), '0:0:0:0::/64');
  assert.equal(await key('fe80::'), 'fe80:0:0:0::/64');
  assert.equal(await key('::ffff:1.2.3.4'), '1.2.3.4');
  assert.equal(await key('1.2.3.4'), '1.2.3.4');
});

test('reverse geocoding needs a real position', async () => {
  const { sent, call } = setup();
  assert.equal((await call('/v1/geocode/reverse?lat=41&lon=29&limit=1')).status, 200);
  assert.equal(sent[0].url.searchParams.get('lat'), '41');
  for (const q of ['', '?lat=41', '?lat=95&lon=29', '?lat=a&lon=29']) assert.equal((await call(`/v1/geocode/reverse${q}`)).status, 400);
  assert.equal(sent.length, 1);
});

test('map matching is rebuilt and counted by its credits', async () => {
  const { sent, counted, call } = setup({ body: '{"features":[]}' });
  assert.equal((await call('/v1/mapmatching', post({ mode: 'truck', extra: 1, waypoints: points(213) }))).status, 200);
  const body = JSON.parse(sent[0].body);
  assert.deepEqual(Object.keys(body), ['mode', 'waypoints']);
  assert.equal(body.mode, 'drive');
  assert.equal(body.waypoints.length, 213);
  assert.equal(counted[0].delta, 3);
});

test('refuses everything else without spending a credit', async () => {
  const { sent, counted, call } = setup();
  assert.equal((await call('/v1/routing?waypoints=1')).status, 404);
  assert.equal((await call('/v1/mapmatching')).status, 404);
  assert.equal((await call('/v1/geocode/autocomplete?text=%20')).status, 400);
  assert.equal((await call('/v1/mapmatching', post('{'))).status, 400);
  assert.equal((await call('/v1/mapmatching', post('null'))).status, 400);
  assert.equal((await call('/v1/mapmatching', post({ waypoints: points(1001) }))).status, 400);
  assert.equal((await call('/v1/mapmatching', post({ waypoints: [{ location: ['a', 1] }, null] }))).status, 400);
  assert.equal((await call('/v1/mapmatching', post('x'.repeat(200_001)))).status, 413);
  assert.equal(sent.length + counted.length, 0);
});

test('stops a caller who asks too much, and a missing key', async () => {
  const limited = setup({ allowed: false });
  assert.equal((await limited.call('/v1/geocode/autocomplete?text=a')).status, 429);
  assert.equal(limited.sent.length, 0);
  const keyless = setup();
  delete keyless.env.GEOAPIFY_KEY;
  assert.equal((await keyless.call('/v1/geocode/autocomplete?text=a')).status, 503);
  assert.deepEqual(await (await keyless.call('/')).json(), { service: 'BandMap proxy', key: 'missing' });
});

test('never shows the key, also when the service refuses it', async () => {
  const { call } = setup({ status: 401, body: '{"message":"gizli"}' });
  const r = await call('/v1/geocode/autocomplete?text=a');
  assert.equal(r.status, 401);
  assert.ok(!(await r.text()).includes('gizli'));
  assert.ok(!(await (await call('/')).text()).includes('gizli'));
});
