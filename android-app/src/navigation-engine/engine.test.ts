import { describe, expect, it } from 'vitest';

import { classifyOsrmManeuver, convertOsrmRoute, type OsrmResponse } from '@/services/routing/osrm';
import type { BandDisplaySettings, LocationData, NavigationRoute } from '@/types';
import { distance } from '@/utils/geo';

import fixture from './__fixtures__/osrm-istanbul.json';
import { BandUpdatePolicy, displayDistance } from './bandUpdatePolicy';
import { NavigationEngine, type NavigationEvent } from './NavigationEngine';
import { simulateTrip } from './simulator';

// A real OSRM answer: Taksim to Karaköy, Istanbul, 2.7 km, 12 steps.
const route: NavigationRoute = convertOsrmRoute((fixture as unknown as OsrmResponse).routes![0], 'driving', 'test', 'OSRM');

function drive(engine: NavigationEngine, fixes: Iterable<LocationData>) {
  const events: NavigationEvent[] = [];
  for (const fix of fixes) events.push(...engine.update(fix).events);
  return events;
}

/** Moves a fix sideways by roughly the given number of metres. */
function shift(fix: LocationData, metres: number): LocationData {
  return { ...fix, lat: fix.lat + metres / 111_320 };
}

describe('OSRM conversion', () => {
  it('keeps every step and places it on the joined geometry', () => {
    expect(route.steps).toHaveLength(12);
    expect(route.steps[0].maneuver.type).toBe('depart');
    expect(route.steps[11].maneuver.type).toBe('arrive');
    expect(route.steps[0].startDistance).toBe(0);
    for (let i = 1; i < route.steps.length; i++) {
      expect(route.steps[i].startDistance).toBeGreaterThanOrEqual(route.steps[i - 1].startDistance);
      // Each step begins at its maneuver point.
      expect(distance(route.geometry[route.steps[i].startIndex], route.steps[i].maneuver.location)).toBeLessThan(1);
    }
    expect(route.steps[11].startDistance).toBeCloseTo(route.distance, 3);
    // The geometry's own length agrees with OSRM's figure to within a percent.
    expect(Math.abs(route.distance - 2703.9) / 2703.9).toBeLessThan(0.01);
  });

  it('classifies maneuvers', () => {
    expect(route.steps.map((s) => s.maneuver.type)).toEqual([
      'depart', 'turn_right', 'straight', 'turn_left', 'turn_right', 'straight',
      'slight_right', 'turn_left', 'turn_left', 'straight', 'slight_right', 'arrive',
    ]);
    expect(classifyOsrmManeuver({ type: 'roundabout', modifier: 'right' })).toBe('roundabout');
    expect(classifyOsrmManeuver({ type: 'turn', modifier: 'uturn' })).toBe('uturn');
    expect(classifyOsrmManeuver({ type: 'turn', modifier: 'sharp left' })).toBe('sharp_left');
    expect(classifyOsrmManeuver({ type: 'fork', modifier: 'slight left' })).toBe('slight_left');
    expect(classifyOsrmManeuver({ type: 'continue' })).toBe('straight');
  });
});

describe('NavigationEngine', () => {
  it('follows a whole trip: every step in order, one arrival', () => {
    const engine = new NavigationEngine();
    engine.setRoute(route);
    const events = drive(engine, simulateTrip(route, { speedKmh: 40, intervalMs: 1000 }));

    const steps = events.filter((e) => e.type === 'step_changed').map((e) => (e as { stepIndex: number }).stepIndex);
    expect(steps).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(events.filter((e) => e.type === 'arrived')).toHaveLength(1);
    expect(events.some((e) => e.type === 'off_route')).toBe(false);
    expect(engine.getState().status).toBe('arrived');
    expect(engine.getState().speed.kmh).toBeCloseTo(40, 0);
  });

  it('alerts with strictly tightening thresholds and never repeats one', () => {
    const engine = new NavigationEngine();
    engine.setRoute(route);
    const perStep = new Map<number, number[]>();
    for (const fix of simulateTrip(route, { speedKmh: 40, intervalMs: 1000 })) {
      const { state, events } = engine.update(fix);
      for (const e of events) {
        if (e.type !== 'alert') continue;
        const list = perStep.get(state.stepIndex) ?? [];
        list.push(e.threshold);
        perStep.set(state.stepIndex, list);
      }
    }
    expect(perStep.size).toBeGreaterThan(5);
    for (const thresholds of perStep.values()) {
      for (let i = 1; i < thresholds.length; i++) expect(thresholds[i]).toBeLessThan(thresholds[i - 1]);
    }
    // Step 4 is 652 m long: all four distances and the "now" alert are announced on it.
    expect(perStep.get(4)).toEqual([500, 200, 100, 50, 0]);
    // Step 3 is 97 m long: it starts inside the 100 m threshold, so 500 and 200 are skipped.
    expect(perStep.get(3)).toEqual([100, 50, 0]);
  });

  it('reports distance to the next maneuver and the street it leads onto', () => {
    const engine = new NavigationEngine();
    engine.setRoute(route);
    const first = simulateTrip(route, { speedKmh: 40, intervalMs: 1000 }).next().value as LocationData;
    const { state } = engine.update(first);
    expect(state.currentStreet).toBe('Kalyoncu Kulluğu Caddesi');
    expect(state.nextManeuver?.type).toBe('turn_right');
    expect(state.nextStreet).toBe('Tarlabaşı Bulvarı');
    expect(state.distanceToManeuver).toBeCloseTo(route.steps[1].startDistance, 0);
    expect(state.distanceRemaining).toBeCloseTo(route.distance, 0);
    expect(state.durationRemaining).toBeCloseTo(276.6, 0);
  });

  it('tolerates GPS noise without declaring the route lost', () => {
    const engine = new NavigationEngine();
    engine.setRoute(route);
    let i = 0;
    const noisy = [...simulateTrip(route, { speedKmh: 40, intervalMs: 1000 })].map((f) => shift(f, (i++ % 2 ? 1 : -1) * 12));
    const events = drive(engine, noisy);
    expect(events.some((e) => e.type === 'off_route')).toBe(false);
    expect(engine.getState().status).toBe('arrived');
  });

  it('declares off route once after three far fixes, and recovers', () => {
    const engine = new NavigationEngine();
    engine.setRoute(route);
    const fixes = [...simulateTrip(route, { speedKmh: 40, intervalMs: 1000 })];
    drive(engine, fixes.slice(0, 20));

    expect(engine.update(shift(fixes[20], 250)).events).toEqual([]);
    expect(engine.update(shift(fixes[21], 250)).events).toEqual([]);
    const third = engine.update(shift(fixes[22], 250));
    expect(third.events.map((e) => e.type)).toEqual(['off_route']);
    expect(third.state.status).toBe('off_route');
    // Still lost: no second off_route event.
    expect(engine.update(shift(fixes[23], 250)).events).toEqual([]);

    const back = engine.update(fixes[24]);
    expect(back.events.map((e) => e.type)).toContain('back_on_route');
    expect(back.state.status).toBe('navigating');
  });

  it('does nothing without a route', () => {
    const engine = new NavigationEngine();
    const { state, events } = engine.update({ lat: 41, lng: 29, timestamp: 0 });
    expect(state.status).toBe('idle');
    expect(events).toEqual([]);
  });
});

describe('BandUpdatePolicy', () => {
  const display: BandDisplaySettings = {
    mode: 'text', showStreet: true, showSpeed: true, showSpeedLimit: true, showEta: true,
    minUpdateIntervalMs: 1000, mapZoom: 16, autoReconnect: true,
  };

  it('rounds distances the way the band shows them', () => {
    expect(displayDistance(23)).toBe(25);
    expect(displayDistance(118)).toBe(120);
    expect(displayDistance(640)).toBe(650);
    expect(displayDistance(2449)).toBe(2400);
  });

  it('sends far fewer messages than fixes, vibrates on alerts, numbers messages in order', () => {
    const engine = new NavigationEngine();
    engine.setRoute(route);
    const policy = new BandUpdatePolicy({ vibrateOnAlerts: true, vibrateOnOffRoute: true, vibrateOnArrival: true, heartbeatMs: 10_000 });
    let fixes = 0;
    let alerts = 0;
    const sent = [];
    // Four fixes a second, as a phone in a car would produce.
    for (const fix of simulateTrip(route, { speedKmh: 40, intervalMs: 250 })) {
      fixes += 1;
      const { state, events } = engine.update(fix);
      alerts += events.filter((e) => e.type === 'alert' || e.type === 'arrived').length;
      const message = policy.next(state, events, display, fix.timestamp, route);
      if (message) sent.push(message);
    }
    // Trip progress for the band's footer and bar.
    expect(sent[0]).toMatchObject({ rem: 2700, dur: 5, p: 0 });
    expect(sent[sent.length - 1].p).toBe(100);
    const progress = sent.map((m) => m.p as number);
    expect(progress).toEqual([...progress].sort((x, y) => x - y));
    expect(sent.length).toBeLessThan(fixes / 2.5);
    expect(sent.map((m) => m.seq)).toEqual(sent.map((_, i) => i));
    expect(sent.filter((m) => m.vib).length).toBe(alerts);
    expect(sent[0]).toMatchObject({ t: 'nav', m: 'turn_right', s: 'Tarlabaşı Bulvarı', v: 40 });
    expect(sent[sent.length - 1]).toMatchObject({ m: 'arrive', d: 0, vib: 2 });
    for (const m of sent) expect(m.eta).toMatch(/^\d\d:\d\d$/);
  });

  it('sends on every fix of a phone that reports once a second, even a little early', () => {
    const engine = new NavigationEngine();
    engine.setRoute(route);
    const policy = new BandUpdatePolicy({ vibrateOnAlerts: false, vibrateOnOffRoute: false, vibrateOnArrival: false, heartbeatMs: 10_000 });
    let sent = 0;
    let at = 0;
    for (const fix of [...simulateTrip(route, { speedKmh: 40, intervalMs: 1000 })].slice(0, 40)) {
      const { state, events } = engine.update(fix);
      if (policy.next(state, events, { ...display, mode: 'map' }, at, route)) sent += 1;
      at += 970;
    }
    expect(sent).toBe(40);
  });

  it('keeps the band informed while off route', () => {
    const engine = new NavigationEngine();
    engine.setRoute(route);
    const policy = new BandUpdatePolicy({ vibrateOnAlerts: true, vibrateOnOffRoute: true, vibrateOnArrival: true, heartbeatMs: 10_000 });
    const fixes = [...simulateTrip(route, { speedKmh: 40, intervalMs: 1000 })];
    for (const fix of fixes.slice(0, 20)) engine.update(fix);
    let last = null;
    for (const fix of fixes.slice(20, 23)) {
      const { state, events } = engine.update(shift(fix, 250));
      last = policy.next(state, events, { ...display, mode: 'map' }, fix.timestamp, route) ?? last;
    }
    // Flagged, vibrating, and still carrying the map from the last position on the route.
    expect(last).toMatchObject({ o: 1, vib: 2 });
    expect(last?.map?.r.length).toBeGreaterThanOrEqual(4);
  });

  it('honours the display switches and keeps a heartbeat while nothing changes', () => {
    const engine = new NavigationEngine();
    engine.setRoute(route);
    const policy = new BandUpdatePolicy({ vibrateOnAlerts: false, vibrateOnOffRoute: false, vibrateOnArrival: false, heartbeatMs: 10_000 });
    const hidden = { ...display, showStreet: false, showSpeed: false, showEta: false };
    const fix = simulateTrip(route, { speedKmh: 40, intervalMs: 1000 }).next().value as LocationData;
    const { state, events } = engine.update(fix);
    const first = policy.next(state, events, hidden, 0);
    expect(first).not.toBeNull();
    expect(first).not.toHaveProperty('s');
    expect(first).not.toHaveProperty('v');
    expect(first).not.toHaveProperty('eta');
    expect(policy.next(state, [], hidden, 5_000)).toBeNull();
    expect(policy.next(state, [], hidden, 10_000)).not.toBeNull();
  });
});

describe('speed limits', () => {
  const limited: NavigationRoute = { ...route, speedLimits: [{ from: 300, to: 900, kmh: 50 }] };

  it('reports the posted limit only on the stretch that has one', () => {
    const engine = new NavigationEngine();
    engine.setRoute(limited);
    const seen = new Map<number | undefined, number>();
    for (const fix of simulateTrip(limited, { speedKmh: 40, intervalMs: 1000 })) {
      const { state } = engine.update(fix);
      const along = limited.distance - state.distanceRemaining;
      if (state.status !== 'navigating') continue;
      expect(state.speed.limitKmh).toBe(along >= 300 && along < 900 ? 50 : undefined);
      seen.set(state.speed.limitKmh, (seen.get(state.speed.limitKmh) ?? 0) + 1);
    }
    expect(seen.get(50)).toBeGreaterThan(10);
    expect(seen.get(undefined)).toBeGreaterThan(10);
  });

  it('uses an estimate only where no limit is posted, and says so', () => {
    const engine = new NavigationEngine();
    engine.setRoute(limited);
    engine.addRouteDetails(route.id, { estimatedLimits: [{ from: 0, to: route.distance, kmh: 70 }] });
    let estimates = 0;
    for (const fix of simulateTrip(limited, { speedKmh: 40, intervalMs: 1000 })) {
      const { state } = engine.update(fix);
      if (state.status !== 'navigating') continue;
      const along = limited.distance - state.distanceRemaining;
      const posted = along >= 300 && along < 900;
      expect(state.speed.limitKmh).toBe(posted ? 50 : 70);
      expect(state.speed.limitEstimated).toBe(posted ? undefined : true);
      if (!posted) estimates += 1;
    }
    expect(estimates).toBeGreaterThan(10);
  });

  it('shows no estimate where the road is posted as unlimited', () => {
    const engine = new NavigationEngine();
    engine.setRoute({ ...route, speedLimits: [{ from: 0, to: route.distance, kmh: 0 }], estimatedLimits: [{ from: 0, to: route.distance, kmh: 130 }] });
    const [fix] = [...simulateTrip(route, { speedKmh: 40, intervalMs: 1000 })].slice(5);
    expect(engine.update(fix).state.speed.limitKmh).toBeUndefined();
  });

  it('accepts details that arrive during the trip without restarting it', () => {
    const engine = new NavigationEngine();
    engine.setRoute(route);
    const fixes = [...simulateTrip(route, { speedKmh: 40, intervalMs: 1000 })];
    for (const fix of fixes.slice(0, 40)) engine.update(fix);
    const before = engine.getState().distanceRemaining;
    expect(engine.getState().speed.limitKmh).toBeUndefined();
    expect(engine.addRouteDetails('another-route', { crossings: [], speedLimits: [] })).toBeNull();
    const updated = engine.addRouteDetails(route.id, { crossings: [], speedLimits: [{ from: 0, to: route.distance, kmh: 30 }] });
    expect(updated?.speedLimits).toHaveLength(1);
    const { state } = engine.update(fixes[40]);
    expect(state.speed.limitKmh).toBe(30);
    expect(state.distanceRemaining).toBeLessThanOrEqual(before);
  });

  it('keeps the limit through one stray fix and drops it once the route is lost', () => {
    const engine = new NavigationEngine();
    engine.setRoute({ ...route, speedLimits: [{ from: 0, to: route.distance, kmh: 50 }] });
    const fixes = [...simulateTrip(route, { speedKmh: 40, intervalMs: 1000 })].slice(0, 40);
    for (const fix of fixes.slice(0, 30)) engine.update(fix);
    expect(engine.update(shift(fixes[30], 300)).state.speed.limitKmh).toBe(50);
    let state = engine.getState();
    for (const fix of fixes.slice(31, 36)) state = engine.update(shift(fix, 300)).state;
    expect(state.status).toBe('off_route');
    expect(state.speed.limitKmh).toBeUndefined();
  });
});
