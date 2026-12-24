import { describe, expect, it } from 'vitest';

import type { SpeedLimitSpan } from '@/types';
import { cumulativeDistances } from '@/utils/geo';

import { Throttle } from '../throttle';
import matched from './__fixtures__/geoapify-mapmatching-istanbul.json';
import istanbul from './__fixtures__/valhalla-route-istanbul.json';
import trace from './__fixtures__/valhalla-trace-istanbul.json';
import { convertGeoapifyMatch, GeoapifySpeedLimits } from './speedLimitEstimates';
import { convertValhallaTrace, convertValhallaTrip } from './valhalla';

const route = convertValhallaTrip(istanbul.trip, 'driving', 'r1', 'Valhalla');
const at = (spans: SpeedLimitSpan[], along: number) => spans.find((s) => along >= s.from && along < s.to)?.kmh;

describe('convertGeoapifyMatch', () => {
  const spans = convertGeoapifyMatch(matched, route);

  it('covers the route in order and without overlaps', () => {
    let covered = 0;
    spans.forEach((s, i) => {
      expect(s.to).toBeGreaterThan(s.from);
      if (i > 0) expect(s.from).toBeGreaterThanOrEqual(spans[i - 1].to);
      covered += s.to - s.from;
    });
    expect(covered / route.distance).toBeGreaterThan(0.97);
    expect(spans.map((s) => s.kmh)).toEqual([50, 30, 50]);
  });

  it('agrees with every posted limit Valhalla knows on the same route', () => {
    const posted = convertValhallaTrace(trace, route).speedLimits!;
    expect(posted.length).toBeGreaterThan(0);
    for (const p of posted) {
      for (let along = p.from + 10; along < p.to - 10; along += 20) expect(at(spans, along)).toBe(p.kmh);
    }
  });

  it('finds the route again after a stretch that matched another road', () => {
    // 6 km north; the matched road leaves the route between 1 and 2 km along a much shorter line.
    const m = 1 / 111_195;
    const e = m / Math.cos((38 * Math.PI) / 180);
    const geometry = [];
    for (let y = 0; y <= 1000; y += 50) geometry.push({ lat: 38 + y * m, lng: 30 });
    for (let x = 50; x <= 1000; x += 50) geometry.push({ lat: 38 + 1000 * m, lng: 30 + x * e });
    for (let x = 950; x >= 0; x -= 50) geometry.push({ lat: 38 + 1100 * m, lng: 30 + x * e });
    for (let y = 1150; y <= 6000; y += 50) geometry.push({ lat: 38 + y * m, lng: 30 });
    const cumulative = cumulativeDistances(geometry);
    const detour = { ...route, geometry, cumulative, distance: cumulative[cumulative.length - 1] };
    const line = Array.from({ length: 121 }, (_, i) => [30, 38 + i * 50 * m]);
    const answer = { features: [{ properties: { legs: [{ steps: line.slice(1).map((_, i) => ({ from_index: i, to_index: i + 1, speed_limit: 50 })) }] }, geometry: { coordinates: [line] } }] };
    const spans = convertGeoapifyMatch(answer, detour);
    expect(at(spans, 500)).toBe(50);
    expect(at(spans, 5000)).toBe(50);
    expect(at(spans, detour.distance - 100)).toBe(50);
  });

  it('ignores roads that are not on the route, and empty answers', () => {
    const elsewhere = structuredClone(matched);
    elsewhere.features[0].geometry.coordinates = elsewhere.features[0].geometry.coordinates.map((l) => l.map(([x, y]) => [x + 0.01, y]));
    expect(convertGeoapifyMatch(elsewhere, route)).toEqual([]);
    expect(convertGeoapifyMatch({}, route)).toEqual([]);
  });
});

describe('GeoapifySpeedLimits', () => {
  const make = (seen: { url: string; points: number }[], status = 200) =>
    new GeoapifySpeedLimits({
      baseUrl: 'https://g.example', apiKey: 'k', throttle: new Throttle(0),
      fetchImpl: (async (url: string, init: RequestInit) => {
        seen.push({ url, points: JSON.parse(init.body as string).waypoints.length });
        return { ok: status === 200, status, json: async () => matched } as Response;
      }) as unknown as typeof fetch,
    });

  it('sends the route\'s own shape and reports what it finds', async () => {
    const seen: { url: string; points: number }[] = [];
    const got: SpeedLimitSpan[][] = [];
    await make(seen).estimate(route, (s) => got.push(s));
    expect(seen).toEqual([{ url: 'https://g.example/v1/mapmatching?apiKey=k', points: 213 }]);
    expect(got).toHaveLength(1);
  });

  it('splits a long route into requests the service accepts, up to a limit', async () => {
    const seen: { url: string; points: number }[] = [];
    const n = 25_000;
    const geometry = Array.from({ length: n }, (_, i) => ({ lat: 38 + i * 1e-4, lng: 30 }));
    const long = { ...route, geometry, cumulative: geometry.map((_, i) => i * 11.12), distance: (n - 1) * 11.12 };
    await make(seen).estimate(long, () => {});
    expect(seen).toHaveLength(10);
    expect(Math.max(...seen.map((s) => s.points))).toBe(1000);
  });

  it('asks again after a lost connection and skips a part the service cannot answer', async () => {
    const outcomes = ['lost', 'lost', 'ok', 'broken', 'ok'];
    const waits: number[] = [];
    const limits = new GeoapifySpeedLimits({
      baseUrl: 'https://g.example', apiKey: 'k', throttle: new Throttle(0), sleep: async (ms) => void waits.push(ms),
      fetchImpl: (async () => {
        const o = outcomes.shift();
        if (o === 'lost') throw new TypeError('Network request failed');
        return { ok: o === 'ok', status: o === 'ok' ? 200 : 500, json: async () => matched } as Response;
      }) as unknown as typeof fetch,
    });
    const geometry = Array.from({ length: 2500 }, (_, i) => ({ lat: 38 + i * 1e-4, lng: 30 }));
    const got: SpeedLimitSpan[][] = [];
    await limits.estimate({ ...route, geometry, cumulative: geometry.map((_, i) => i * 11.12), distance: 2499 * 11.12 }, (s) => got.push(s));
    expect(waits).toEqual([3000, 10_000]);
    expect(got).toHaveLength(2);
    expect(outcomes).toEqual([]);
  });

  const busy = (statuses: number[], waits: number[]) =>
    new GeoapifySpeedLimits({
      baseUrl: 'https://g.example', throttle: new Throttle(0), sleep: async (ms) => void waits.push(ms),
      fetchImpl: (async () => {
        const status = statuses.shift()!;
        return { ok: status === 200, status, json: async () => matched } as Response;
      }) as unknown as typeof fetch,
    });
  const threeParts = () => {
    const geometry = Array.from({ length: 2500 }, (_, i) => ({ lat: 38 + i * 1e-4, lng: 30 }));
    return { ...route, geometry, cumulative: geometry.map((_, i) => i * 11.12), distance: 2499 * 11.12 };
  };

  it('waits out a limit on requests a minute and goes on with the route', async () => {
    const statuses = [200, 429, 200, 200];
    const waits: number[] = [];
    let parts = 0;
    await busy(statuses, waits).estimate(threeParts(), () => (parts += 1));
    expect(waits).toEqual([3000]);
    expect(parts).toBe(3);
    expect(statuses).toEqual([]);
  });

  it('gives up on the whole route when it is still refused after the last wait', async () => {
    const statuses = [200, 429, 429, 429, 429, 429, 200];
    const waits: number[] = [];
    await expect(busy(statuses, waits).estimate(threeParts(), () => {})).rejects.toMatchObject({ kind: 'bad_response' });
    expect(waits).toEqual([3000, 10_000, 30_000, 60_000]);
    // The third part is not asked for.
    expect(statuses).toEqual([200]);
  });

  it('stops waiting for a route that is no longer driven', async () => {
    const abort = new AbortController();
    const statuses = [429, 200];
    const limits = new GeoapifySpeedLimits({
      baseUrl: 'https://g.example', throttle: new Throttle(0), sleep: async () => abort.abort(),
      fetchImpl: (async () => ({ ok: false, status: statuses.shift()! })) as unknown as typeof fetch,
    });
    await expect(limits.estimate(route, () => {}, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(statuses).toEqual([200]);
  });

  it('sends no key when the proxy adds it', async () => {
    const urls: string[] = [];
    const limits = new GeoapifySpeedLimits({
      baseUrl: 'https://proxy.example', throttle: new Throttle(0),
      fetchImpl: (async (url: string) => {
        urls.push(url);
        return { ok: true, status: 200, json: async () => matched } as Response;
      }) as unknown as typeof fetch,
    });
    await limits.estimate(route, () => {});
    expect(urls).toEqual(['https://proxy.example/v1/mapmatching']);
  });

  it('asks nothing for someone on foot and fails on a refused key', async () => {
    const seen: { url: string; points: number }[] = [];
    await make(seen).estimate({ ...route, mode: 'walking' }, () => {});
    expect(seen).toEqual([]);
    await expect(make(seen, 401).estimate(route, () => {})).rejects.toMatchObject({ kind: 'bad_response' });
  });
});
