import { describe, expect, it } from 'vitest';

import type { NavigationRoute } from '@/types';

import { Throttle } from '../throttle';
import alternates from './__fixtures__/valhalla-route-alternates.json';
import istanbul from './__fixtures__/valhalla-route-istanbul.json';
import roundabout from './__fixtures__/valhalla-route-roundabout.json';
import trace from './__fixtures__/valhalla-trace-istanbul.json';
import { FallbackRoutingProvider } from './fallback';
import { RoutingError, type RoutingProvider } from './RoutingProvider';
import { classifyValhallaManeuver, convertValhallaTrace, convertValhallaTrip, ValhallaRoutingProvider, type ValhallaTraceResponse } from './valhalla';

const noWait = () => new Throttle(0);

function jsonFetch(answers: unknown[], seen: { url: string; body: any }[] = []): typeof fetch {
  let i = 0;
  return (async (url: string, init: RequestInit) => {
    seen.push({ url, body: JSON.parse(init.body as string) });
    const answer = answers[Math.min(i++, answers.length - 1)];
    return { status: 200, ok: true, json: async () => answer } as Response;
  }) as unknown as typeof fetch;
}

describe('convertValhallaTrip', () => {
  const route = convertValhallaTrip(istanbul.trip, 'driving', 'r1', 'Valhalla');

  it('decodes the shape and keeps the maneuver indices on it', () => {
    expect(route.geometry).toHaveLength(213);
    expect(route.geometry[0].lat).toBeCloseTo(41.037, 2);
    expect(route.geometry[0].lng).toBeCloseTo(28.977, 2);
    expect(route.steps.map((s) => s.startIndex)).toEqual(istanbul.trip.legs[0].maneuvers.map((m) => m.begin_shape_index));
    expect(route.cumulative).toHaveLength(213);
  });

  it('agrees with the server about the length within one percent', () => {
    expect(Math.abs(route.distance - istanbul.trip.summary.length * 1000)).toBeLessThan(35);
    expect(route.duration).toBe(istanbul.trip.summary.time);
  });

  it('maps maneuver types and road names', () => {
    expect(route.steps.map((s) => s.maneuver.type)).toEqual([
      'depart', 'turn_right', 'turn_left', 'turn_left', 'turn_right', 'sharp_right', 'arrive',
    ]);
    expect(route.steps[1].name).toBe('Tarlabaşı Bulvarı');
    expect(route.steps[4].name).toBe('');
    expect(route.steps[1].distance).toBeCloseTo(1393, 0);
  });

  it('turns enter + exit of a roundabout into one step with the exit number', () => {
    const r = convertValhallaTrip(roundabout.trip, 'driving', 'r2', 'Valhalla');
    const rounds = r.steps.filter((s) => s.maneuver.type === 'roundabout');
    expect(rounds).toHaveLength(2);
    expect(rounds[0].maneuver.exit).toBe(5);
    expect(rounds[0].name).toBe('Avenue de la Grande Armée');
    expect(rounds[0].distance).toBeCloseTo(782, 0);
    expect(rounds[1].maneuver.exit).toBe(1);
    expect(r.steps).toHaveLength(roundabout.trip.legs[0].maneuvers.length - 2);
  });

  it('rejects a trip without a shape', () => {
    expect(() => convertValhallaTrip({ legs: [{ maneuvers: [], shape: '' }], summary: { time: 0, length: 0 } }, 'driving', 'x', 'V')).toThrow(RoutingError);
  });

  it('classifies ramps, forks and unknown types', () => {
    expect(classifyValhallaManeuver(20)).toBe('slight_right');
    expect(classifyValhallaManeuver(24)).toBe('slight_left');
    expect(classifyValhallaManeuver(13)).toBe('uturn');
    expect(classifyValhallaManeuver(28)).toBe('straight');
    expect(classifyValhallaManeuver(999)).toBe('straight');
  });
});

describe('convertValhallaTrace', () => {
  const route = convertValhallaTrip(istanbul.trip, 'driving', 'r1', 'Valhalla');
  const details = convertValhallaTrace(trace as ValhallaTraceResponse, route);

  it('reads the posted limits as stretches of the route', () => {
    expect(details.speedLimits).toHaveLength(1);
    const [span] = details.speedLimits!;
    expect(span.kmh).toBe(30);
    expect(span.from).toBeGreaterThan(0);
    expect(span.to).toBeGreaterThan(span.from);
    expect(span.to).toBeLessThan(route.distance);
  });

  it('keeps only side roads a car can take', () => {
    // The first junction has one residential side road at 68°.
    expect(details.crossings[0].sideRoads).toEqual([68]);
    expect(details.crossings[0].along).toBeCloseTo(route.cumulative[1], 5);
    const all = details.crossings.flatMap((c) => c.sideRoads);
    // 76 intersecting edges in the sample, 24 of them footways, crossings and paths.
    // Another 17 are one-way roads that only lead into the junction.
    expect(all).toHaveLength(35);
    for (let i = 1; i < details.crossings.length; i++) expect(details.crossings[i].along).toBeGreaterThanOrEqual(details.crossings[i - 1].along);
  });

  it('lets a pedestrian turn into footways but not onto zebra crossings', () => {
    const walking = convertValhallaTrace(trace as ValhallaTraceResponse, { ...route, mode: 'walking' });
    expect(walking.crossings.flatMap((c) => c.sideRoads)).toHaveLength(68);
    // Limits for cars are not shown to someone on foot.
    expect(walking.speedLimits).toEqual([]);
  });

  it('keeps "unlimited" as 0 and ignores zero and broken edges', () => {
    const odd: ValhallaTraceResponse = {
      edges: [
        { begin_shape_index: 0, end_shape_index: 3, speed_limit: 'unlimited' },
        { begin_shape_index: 3, end_shape_index: 5, speed_limit: 0 },
        { begin_shape_index: 5, end_shape_index: 9999, speed_limit: 50 },
        { begin_shape_index: 5, end_shape_index: 8, speed_limit: 50 },
        { begin_shape_index: 8, end_shape_index: 10, speed_limit: 50 },
        { begin_shape_index: 10, end_shape_index: 12, speed_limit: 70 },
      ],
    };
    const d = convertValhallaTrace(odd, route);
    expect(d.speedLimits!.map((s) => s.kmh)).toEqual([0, 50, 70]);
    expect(d.speedLimits![1].from).toBe(route.cumulative[5]);
    expect(d.speedLimits![1].to).toBe(route.cumulative[10]);
    expect(d.crossings).toEqual([]);
  });
});

describe('ValhallaRoutingProvider', () => {
  it('asks in kilometres, with the heading, and returns alternatives', async () => {
    const seen: { url: string; body: any }[] = [];
    const provider = new ValhallaRoutingProvider({ baseUrl: 'https://v.example', language: 'tr-TR', fetchImpl: jsonFetch([alternates], seen), throttle: noWait() });
    const routes = await provider.getRoutes({ origin: { lat: 41.037, lng: 28.977 }, destination: { lat: 41.0766, lng: 29.013 }, mode: 'cycling', heading: -10, alternatives: true });
    expect(routes).toHaveLength(3);
    expect(new Set(routes.map((r) => r.id)).size).toBe(3);
    expect(seen[0].url).toBe('https://v.example/route');
    expect(seen[0].body).toMatchObject({ costing: 'bicycle', units: 'kilometers', alternates: 2, language: 'tr-TR' });
    expect(seen[0].body.locations[0]).toEqual({ lat: 41.037, lon: 28.977, heading: 350, heading_tolerance: 45 });
  });

  it('fetches details for a route it produced by walking the same shape', async () => {
    const seen: { url: string; body: any }[] = [];
    const provider = new ValhallaRoutingProvider({ baseUrl: 'https://v.example', fetchImpl: jsonFetch([istanbul, trace], seen), throttle: noWait() });
    const [route] = await provider.getRoutes({ origin: { lat: 41.037, lng: 28.977 }, destination: { lat: 41.0256, lng: 28.9869 }, mode: 'driving' });
    const details = await provider.getRouteDetails(route);
    expect(seen[1].url).toBe('https://v.example/trace_attributes');
    expect(seen[1].body).toMatchObject({ encoded_polyline: istanbul.trip.legs[0].shape, shape_match: 'edge_walk', costing: 'auto', units: 'kilometers' });
    expect(details!.speedLimits![0].kmh).toBe(30);
    expect(await provider.getRouteDetails({ ...route, id: 'someone-else' })).toBeNull();
  });

  it('tells "no route" from a broken answer and an unreachable server', async () => {
    const make = (answer: unknown) => new ValhallaRoutingProvider({ baseUrl: 'x', fetchImpl: jsonFetch([answer]), throttle: noWait() });
    const request = { origin: { lat: 0, lng: 0 }, destination: { lat: 1, lng: 1 }, mode: 'driving' as const };
    await expect(make({ error_code: 442, error: 'No path could be found for input' }).getRoutes(request)).rejects.toMatchObject({ kind: 'no_route' });
    await expect(make({ error_code: 120, error: 'Insufficient number of locations provided' }).getRoutes(request)).rejects.toMatchObject({ kind: 'bad_response' });
    await expect(make({ error_code: 154, error: 'Path distance exceeds the max distance limit' }).getRoutes(request)).rejects.toMatchObject({ kind: 'too_far' });
    const down = new ValhallaRoutingProvider({ baseUrl: 'x', throttle: noWait(), fetchImpl: (async () => { throw new TypeError('Network request failed'); }) as unknown as typeof fetch });
    await expect(down.getRoutes(request)).rejects.toMatchObject({ kind: 'network' });
  });
});

describe('FallbackRoutingProvider', () => {
  const request = { origin: { lat: 0, lng: 0 }, destination: { lat: 1, lng: 1 }, mode: 'driving' as const };
  const fake = (name: string, result: () => Promise<NavigationRoute[]>, calls: string[]): RoutingProvider => ({
    name,
    modes: ['driving'],
    getRoutes: () => {
      calls.push(name);
      return result();
    },
  });
  const ok = async () => [{ id: 'r' } as NavigationRoute];

  it('uses the second service when the first is down, and rests the first for a while', async () => {
    const calls: string[] = [];
    let now = 0;
    const provider = new FallbackRoutingProvider(
      [fake('A', async () => { throw new RoutingError('down', 'network'); }, calls), fake('B', ok, calls)],
      1000,
      () => now,
    );
    await provider.getRoutes(request);
    await provider.getRoutes(request);
    expect(calls).toEqual(['A', 'B', 'B']);
    now = 2000;
    await provider.getRoutes(request);
    expect(calls.slice(3)).toEqual(['A', 'B']);
  });

  it('asks the second service for a trip the first finds too long, without resting the first', async () => {
    const calls: string[] = [];
    let far = true;
    const first = fake('A', async () => { if (far) throw new RoutingError('far', 'too_far'); return ok(); }, calls);
    const provider = new FallbackRoutingProvider([first, fake('B', ok, calls)]);
    await provider.getRoutes(request);
    far = false;
    await provider.getRoutes(request);
    expect(calls).toEqual(['A', 'B', 'A']);
  });

  it('passes "no route" on without asking the second service', async () => {
    const calls: string[] = [];
    const provider = new FallbackRoutingProvider([fake('A', async () => { throw new RoutingError('none', 'no_route'); }, calls), fake('B', ok, calls)]);
    await expect(provider.getRoutes(request)).rejects.toMatchObject({ kind: 'no_route' });
    expect(calls).toEqual(['A']);
  });
});
