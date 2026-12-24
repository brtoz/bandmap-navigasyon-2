import { describe, expect, it } from 'vitest';

import type { LatLng, LocationData, NavigationRoute, TravelMode } from '@/types';
import { bearing, cumulativeDistances } from '@/utils/geo';

import { BandUpdatePolicy } from './bandUpdatePolicy';
import { NavigationEngine, type NavigationEvent } from './NavigationEngine';

const M = 1 / 111_195;

/** A place given in metres north and east of a fixed point on the equator. */
const place = (north: number, east: number): LatLng => ({ lat: north * M, lng: east * M });

/** A route through the given places, with one step to the end. */
function routeThrough(geometry: LatLng[], mode: TravelMode = 'driving'): NavigationRoute {
  const cumulative = cumulativeDistances(geometry);
  const distance = cumulative[cumulative.length - 1];
  const end = geometry[geometry.length - 1];
  return {
    id: 'r', provider: 'test', mode, destination: end, geometry, cumulative, distance, duration: distance / 10, crossings: [],
    steps: [
      { startIndex: 0, startDistance: 0, distance, duration: distance / 10, name: 'A', maneuver: { type: 'depart', location: geometry[0] } },
      { startIndex: geometry.length - 1, startDistance: distance, distance: 0, duration: 0, name: '', maneuver: { type: 'arrive', location: end } },
    ],
  } as unknown as NavigationRoute;
}

/** Due east for the given number of metres, with a point every 100 m. */
const east = (metres: number, mode?: TravelMode) =>
  routeThrough(Array.from({ length: metres / 100 + 1 }, (_, i) => place(0, i * 100)), mode);

function fix(seconds: number, north: number, eastward: number, more: Partial<LocationData> = {}): LocationData {
  return { ...place(north, eastward), accuracy: 5, timestamp: seconds * 1000, ...more };
}

function feed(engine: NavigationEngine, fixes: LocationData[]): NavigationEvent['type'][] {
  return fixes.flatMap((f) => engine.update(f).events.map((e) => e.type)).filter((t) => t !== 'alert' && t !== 'step_changed');
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('a gap without fixes', () => {
  const gaps: [TravelMode, number, number][] = [
    ['driving', 22, 40],
    ['driving', 33, 120],
    ['cycling', 6, 90],
    ['walking', 1.4, 115],
    ['walking', 1.4, 180],
  ];
  it.each(gaps)('keeps a traveller on the route: %s at %d m/s for %d s', (mode, speed, seconds) => {
    const engine = new NavigationEngine();
    engine.setRoute(east(20_000, mode));
    const at = (t: number) => fix(t, 0, t * speed, { speed, heading: 90 });
    const events = feed(engine, [...range(20).map(at), ...range(10).map((i) => at(20 + seconds + i))]);
    expect(events).toEqual([]);
    expect(engine.getState().distanceRemaining).toBeCloseTo(20_000 - (29 + seconds) * speed, -1);
  });

  it('does not let the search grow while fixes keep coming', () => {
    // 700 m ahead the route passes 10 m beside its own start.
    const loop = routeThrough([place(0, 0), place(0, 350), place(10, 350), place(10, -2000)]);
    const engine = new NavigationEngine();
    engine.setRoute(loop);
    feed(engine, range(300).map((t) => fix(t, 0, 0)));
    expect(engine.getState().distanceRemaining).toBeCloseTo(loop.distance, 0);
  });

  it('covers the way travelled while a new route was being fetched', () => {
    const engine = new NavigationEngine();
    engine.setRoute(east(5000), undefined, 0);
    expect(feed(engine, range(6).map((i) => fix(25 + i, 0, (25 + i) * 25, { speed: 25, heading: 90 })))).toEqual([]);
    expect(engine.getState().distanceRemaining).toBeCloseTo(4250, 0);
  });

  it('ignores fixes from cell towers instead of declaring the route lost', () => {
    const engine = new NavigationEngine();
    engine.setRoute(east(5000));
    const events = feed(engine, [
      ...range(10).map((t) => fix(t, 0, t * 20)),
      ...range(8).map((i) => fix(10 + i, 300, 200, { accuracy: 1500 })),
      ...range(5).map((i) => fix(18 + i, 0, (18 + i) * 20)),
    ]);
    expect(events).toEqual([]);
  });

  it.each([
    ['near the destination', 2000, 1950],
    ['far ahead', 20_000, 2400],
  ])('does not place a cell tower fix that happens to lie close to the route: %s', (_, length, stray) => {
    const engine = new NavigationEngine();
    engine.setRoute(east(length));
    const at = (t: number) => fix(t, 0, t * 15, { speed: 15, heading: 90 });
    const before = feed(engine, range(20).map(at));
    // 45 s in a tunnel.
    expect([...before, ...feed(engine, [fix(65, 60, stray, { accuracy: 900 }), ...range(10).map((i) => at(66 + i))])]).toEqual([]);
    expect(engine.getState().distanceRemaining).toBeCloseTo(length - 75 * 15, -1);
  });

  it('does not take a cell tower fix for the return to the route', () => {
    const engine = new NavigationEngine();
    engine.setRoute(east(5000));
    feed(engine, [fix(0, 0, 0), ...range(5).map((i) => fix(1 + i, 400, 0))]);
    expect(engine.getState().status).toBe('off_route');
    expect(feed(engine, [fix(7, 20, 0, { accuracy: 800 })])).toEqual([]);
    expect(feed(engine, [fix(8, 20, 0)])).toEqual(['back_on_route']);
  });
});

describe('a start away from the road', () => {
  it('raises no alarm while the traveller stands or walks to the route', () => {
    const engine = new NavigationEngine();
    engine.setRoute(east(2000, 'walking'));
    const events = feed(engine, [...range(60).map((t) => fix(t, 80 + (t % 3), 0, { accuracy: 10 })), ...range(60).map((i) => fix(60 + i, 80 - i * 1.4, 0, { accuracy: 10 }))]);
    expect(events).toEqual([]);
    expect(engine.getState().distanceFromRoute).toBeLessThan(5);
  });

  it('notices when the traveller goes away from the route instead', () => {
    const engine = new NavigationEngine();
    engine.setRoute(east(2000));
    expect(feed(engine, range(30).map((t) => fix(t, 80 + t * 10, 0)))).toEqual(['off_route']);
  });

  it('goes back to the normal limit once the route has been reached', () => {
    const engine = new NavigationEngine();
    engine.setRoute(east(2000));
    feed(engine, [fix(0, 90, 0), fix(1, 90, 0), fix(2, 5, 0)]);
    expect(feed(engine, [fix(3, 80, 0), fix(4, 80, 0), fix(5, 80, 0)])).toEqual(['off_route']);
  });
});

describe('the wrong way', () => {
  const back = (t: number, from: number) => fix(t, 8, from - (t - 100) * 25, { speed: 25, heading: 270 });

  it('is off the route once, without coming back by itself', () => {
    const engine = new NavigationEngine();
    engine.setRoute(east(5000));
    feed(engine, range(100).map((t) => fix(t, 0, t * 25, { speed: 25, heading: 90 })));
    expect(feed(engine, range(4).map((i) => back(100 + i, 2500)))).toEqual([]);
    expect(feed(engine, range(40).map((i) => back(104 + i, 2500)))).toEqual(['off_route']);
    // Waiting at a light, still pointing the wrong way.
    expect(feed(engine, [fix(150, 8, 1300, { speed: 0 })])).toEqual([]);
    expect(engine.getState().status).toBe('off_route');
    // Turned round.
    expect(feed(engine, [fix(160, 0, 1350, { speed: 10, heading: 88 })])).toEqual(['back_on_route']);
  });

  it('is not assumed from single odd headings or while hardly moving', () => {
    const engine = new NavigationEngine();
    engine.setRoute(east(5000));
    const odd = range(60).map((t) => fix(t, 0, t * 10, { speed: 10, heading: t % 5 === 4 ? 90 : 270 }));
    const slow = range(30).map((i) => fix(60 + i, 0, 600 - i, { speed: 1, heading: 270 }));
    expect(feed(engine, [...odd, ...slow])).toEqual([]);
  });

  it('is the right way where the route itself turns round', () => {
    const line = [...range(11).map((i) => place(0, i * 100)), ...range(31).slice(1).map((i) => place(0, 1000 - i * 100))];
    const route = routeThrough(line);
    const engine = new NavigationEngine();
    engine.setRoute(route);
    // Not even one odd heading on the way out can make it skip ahead for good.
    const out = range(50).map((t) => fix(t, 0, t * 20, { speed: 20, heading: t === 30 ? 270 : 90 }));
    const home = range(100).map((i) => fix(50 + i, 0, 1000 - i * 20, { speed: 20, heading: 270 }));
    expect(feed(engine, [...out, ...home])).toEqual([]);
    expect(engine.getState().distanceRemaining).toBeCloseTo(route.distance - 1000 - 99 * 20, -1);
    expect(bearing(line[20], line[21])).toBeCloseTo(270, 0);
  });
});

describe('speed', () => {
  it('is not taken from the jump to a very poor fix and back', () => {
    const engine = new NavigationEngine();
    engine.setRoute(east(5000));
    feed(engine, range(10).map((t) => fix(t, 0, t * 10)));
    const before = engine.getState().speed.kmh;
    feed(engine, [fix(10, 0, 900, { accuracy: 900 }), fix(11, 0, 110)]);
    expect(Math.abs(engine.getState().speed.kmh - before)).toBeLessThan(2);
  });
});

describe('a band message without a new fix', () => {
  it('leaves the pace of the next one alone', () => {
    const route = east(5000);
    const engine = new NavigationEngine();
    engine.setRoute(route);
    const policy = new BandUpdatePolicy({ vibrateOnAlerts: false, vibrateOnOffRoute: false, vibrateOnArrival: false, heartbeatMs: 2600 });
    const display = {
      mode: 'map' as const, showStreet: true, showSpeed: true, showSpeedLimit: true, showEta: true,
      minUpdateIntervalMs: 1000, mapZoom: 16, autoReconnect: true,
    };
    const glide = (t: number) => {
      const { state, events } = engine.update(fix(t, 0, t * 20, { speed: 20, heading: 90 }));
      return policy.next(state, events, display, t * 1000, route)?.map?.g;
    };
    glide(1);
    const steady = glide(2);
    expect(steady).toBeGreaterThan(0);
    // Nothing is known about the movement any more: the map stands still.
    const repeat = policy.next(engine.getState(), [], display, 4600, route)?.map;
    expect(repeat).toBeDefined();
    expect(repeat?.g).toBeUndefined();
    expect(glide(6)).toBe(steady);
  });
});
