import { describe, expect, it } from 'vitest';

import { convertOsrmRoute, type OsrmResponse } from '@/services/routing/osrm';
import type { BandDisplaySettings, NavigationRoute } from '@/types';

import fixture from './__fixtures__/osrm-istanbul.json';
import { BAND_MAP, bandScale, buildBandMap, METRES_PER_PIXEL } from './bandMap';
import { BandUpdatePolicy } from './bandUpdatePolicy';
import { NavigationEngine } from './NavigationEngine';
import { simulateTrip } from './simulator';

const route: NavigationRoute = convertOsrmRoute((fixture as unknown as OsrmResponse).routes![0], 'driving', 'test', 'OSRM');

/** A straight road north for 1 km, then east: geometry that makes the projection easy to check. */
function corner(): NavigationRoute {
  const north = 1000 / 111_195;
  const east = 500 / (111_195 * Math.cos((41 * Math.PI) / 180));
  const geometry = [{ lat: 41, lng: 29 }, { lat: 41 + north, lng: 29 }, { lat: 41 + north, lng: 29 + east }];
  return {
    id: 'corner', mode: 'driving', origin: geometry[0], destination: geometry[2], distance: 1500, duration: 120,
    geometry, cumulative: [0, 1000, 1500], provider: 'test',
    steps: [
      { maneuver: { type: 'depart', location: geometry[0] }, name: 'A', distance: 1000, duration: 80, startIndex: 0, startDistance: 0 },
      { maneuver: { type: 'turn_right', location: geometry[1] }, name: 'B', distance: 500, duration: 40, startIndex: 1, startDistance: 1000 },
      { maneuver: { type: 'arrive', location: geometry[2] }, name: '', distance: 0, duration: 0, startIndex: 2, startDistance: 1500 },
    ],
    crossings: [{ location: geometry[1], along: 1000, sideRoads: [270] }],
  };
}

describe('buildBandMap', () => {
  it('draws the road ahead upwards from the traveller', () => {
    // 800 m along, heading north; at 2 m per pixel, so the corner is 100 px ahead.
    const map = buildBandMap(corner(), 800, 0, 1000, undefined, 2);
    const [x0, y0, x1, y1] = map.r;
    expect(x0).toBe(BAND_MAP.userX);
    expect(y0).toBeGreaterThan(BAND_MAP.userY); // starts a little behind the traveller
    expect([x1, y1]).toEqual([BAND_MAP.userX, BAND_MAP.userY - 100]);
    // After the corner the road runs east, which is to the right on a north-heading map.
    expect(map.r[4]).toBeGreaterThan(BAND_MAP.userX + 50);
    expect(map.r[5]).toBe(y1);
    expect(map.m).toEqual([BAND_MAP.userX, BAND_MAP.userY - 100]);
    // The side road to the west is a stub pointing left from the corner.
    expect(map.s).toEqual([BAND_MAP.userX, BAND_MAP.userY - 100, BAND_MAP.userX - 34, BAND_MAP.userY - 100]);
  });

  it('turns the map with the direction of travel', () => {
    // 30 m past the corner, heading east: the road ahead must again point up.
    const map = buildBandMap(corner(), 1030, 90, undefined, undefined, 2);
    const n = map.r.length;
    expect(map.r[n - 2]).toBe(BAND_MAP.userX);
    expect(map.r[n - 1]).toBeLessThan(BAND_MAP.userY - 50);
    // The road already travelled ran north, so it comes in from the right of an east-heading map,
    // through the corner 15 px behind the traveller.
    expect(map.r[0]).toBeGreaterThan(BAND_MAP.userX);
    expect([map.r[2], map.r[3]]).toEqual([BAND_MAP.userX, BAND_MAP.userY + 15]);
  });

  it('draws the turn as an arrow pointing the way out of it', () => {
    const map = buildBandMap(corner(), 800, 0, 1000, undefined, 2);
    // From 38 px before the corner, through it, to 44 px along the road to the right.
    expect(map.w).toEqual([BAND_MAP.userX, BAND_MAP.userY - 62, BAND_MAP.userX, BAND_MAP.userY - 100, BAND_MAP.userX + 44, BAND_MAP.userY - 100]);
    expect(map.a).toBe(4); // a quarter turn clockwise from up: pointing right
  });

  it('sends buildings as boxes beside the road and leaves out what cannot help', () => {
    const at = (east: number, north: number) => ({ lat: 41 + (800 + north) / 111_195, lng: 29 + east / (111_195 * Math.cos((41 * Math.PI) / 180)) });
    const box = (e0: number, n0: number, e1: number, n1: number) => ({ ring: [at(e0, n0), at(e1, n0), at(e1, n1), at(e0, n1)] });
    const map = buildBandMap(corner(), 800, 0, 1000, [
      box(20, 40, 60, 80),     // a 40 m block to the right of the road, 40 m ahead
      box(-90, 10, -30, 50),   // a larger one to the left
      box(200, 0, 204, 4),     // a 4 m shed: too small to draw
      box(-5000, 0, -4000, 900), // far away: outside the map
    ], 2);
    // Largest first; each box 2 m per pixel, shrunk by a pixel on every side.
    expect(map.b).toEqual([
      BAND_MAP.userX - 45 + 1, BAND_MAP.userY - 25 + 1, 28, 18,
      BAND_MAP.userX + 10 + 1, BAND_MAP.userY - 40 + 1, 18, 18,
    ]);
  });

  it('comes closer at a turn and widens on a fast road, without flipping back and forth', () => {
    const normal = METRES_PER_PIXEL.driving;
    expect(bandScale('driving', 50, 600)).toBe(normal);
    const near = bandScale('driving', 50, 120, normal);
    expect(near).toBeLessThan(normal);
    expect(bandScale('driving', 50, 150, normal)).toBe(normal);
    expect(bandScale('driving', 50, 150, near)).toBe(near); // stays close a little longer
    const wide = bandScale('driving', 90, 2000, normal);
    expect(wide).toBeGreaterThan(normal);
    expect(bandScale('driving', 75, 2000, wide)).toBe(wide);
    expect(bandScale('driving', 75, 2000, normal)).toBe(normal);
    expect(bandScale('walking', 90, 2000)).toBe(METRES_PER_PIXEL.walking);
  });

  it('stays small and inside the box on a real route', () => {
    const engine = new NavigationEngine();
    engine.setRoute(route);
    const policy = new BandUpdatePolicy({ vibrateOnAlerts: true, vibrateOnOffRoute: true, vibrateOnArrival: true, heartbeatMs: 10_000 });
    const display: BandDisplaySettings = {
      mode: 'map', showStreet: true, showSpeed: true, showSpeedLimit: true, showEta: true,
      minUpdateIntervalMs: 1000, mapZoom: 16, autoReconnect: true,
    };
    const frames = [];
    let fixes = 0;
    for (const fix of simulateTrip(route, { speedKmh: 40, intervalMs: 250 })) {
      fixes += 1;
      const { state, events } = engine.update(fix);
      const message = policy.next(state, events, display, fix.timestamp, route);
      if (!message) continue;
      frames.push(message);
      if (!message.map) continue;
      expect(message.map.r.length).toBeGreaterThanOrEqual(4);
      expect(message.map.r.length).toBeLessThanOrEqual(36);
      expect((message.map.s ?? []).length).toBeLessThanOrEqual(40);
      // All but the last vertex are inside the box; the last may be just past its edge.
      for (let i = 0; i + 3 < message.map.r.length; i += 2) {
        expect(message.map.r[i]).toBeGreaterThanOrEqual(-1);
        expect(message.map.r[i]).toBeLessThanOrEqual(BAND_MAP.width + 1);
      }
      expect(JSON.stringify(message).length).toBeLessThan(900);
    }
    const withMap = frames.filter((m) => m.map);
    expect(withMap.length).toBeGreaterThan(100);
    // Fixes a quarter of a second apart: about every third one is sent.
    expect(frames.length).toBeLessThanOrEqual(fixes / 3 + 20);
    // The glide is the speed in band pixels: 40 km/h is 11.1 m/s, at 1.1 m per pixel or 0.72 at a turn.
    const glides = withMap.slice(1).map((m) => m.map?.g ?? 0);
    expect(Math.max(...glides)).toBeLessThanOrEqual(17);
    expect(glides.filter((g) => g >= 9).length).toBeGreaterThan(glides.length * 0.7);
    expect(frames[frames.length - 1].map).toBeUndefined(); // the arrival screen has no map
  });
});
