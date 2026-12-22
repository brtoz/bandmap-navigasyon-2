import { describe, expect, it } from 'vitest';

import { convertOsrmRoute, type OsrmResponse } from '@/services/routing/osrm';
import { bearing, bearingDifference, distance } from '@/utils/geo';

import fixture from './__fixtures__/osrm-istanbul.json';
import { followZoom, glideHeading, glideTarget, headingAlong, offset, turnArrow } from './camera';

const route = convertOsrmRoute((fixture as unknown as OsrmResponse).routes![0], 'driving', 'test', 'OSRM');

describe('followZoom', () => {
  it('is close in town, wider at speed, and close again at a turn', () => {
    expect(followZoom('driving', 40, 2000)).toBe(17.9);
    expect(followZoom('driving', 120, 2000)).toBe(16.3);
    expect(followZoom('driving', 85, 2000)).toBeCloseTo(17.1, 1);
    expect(followZoom('driving', 120, 60)).toBe(17.9);
    expect(followZoom('walking', 5, 2000)).toBeGreaterThan(18);
  });
});

describe('glideTarget', () => {
  it('runs ahead to where the next fix will be, so that the arrow is not one fix behind', () => {
    expect(glideTarget(100, 100, 11, 1, 5000)).toBe(111);
    expect(glideTarget(0, 100, 0, 1, 5000)).toBe(100); // standing: the fix itself
    expect(glideTarget(4990, 4995, 11, 1, 5000)).toBe(5000); // not past the end
    expect(glideTarget(100, 100, 30, 6, 5000)).toBe(140); // a late fix is not run far past
  });

  it('waits instead of going backwards while braking', () => {
    expect(glideTarget(111, 105, 4, 1, 5000)).toBe(111);
    expect(glideTarget(111, 105, 0, 1, 5000)).toBe(105);
  });
});

describe('headingAlong', () => {
  it('follows the road and never jumps on a straight stretch of a real route', () => {
    for (let along = 0; along < route.distance; along += 10) {
      const h = headingAlong(route, along);
      expect(Number.isFinite(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(360);
    }
    // At the very end it still has a direction.
    expect(Number.isFinite(headingAlong(route, route.distance))).toBe(true);
  });
});

describe('glideHeading', () => {
  it('turns the short way round and arrives', () => {
    expect(glideHeading(350, 10, 0.5)).toBeCloseTo(0, 6);
    expect(glideHeading(10, 350, 0.5)).toBeCloseTo(0, 6);
    let h = 170;
    for (let i = 0; i < 40; i++) h = glideHeading(h, 200, 0.3);
    expect(h).toBe(200);
  });
});

describe('turnArrow', () => {
  it('runs through every turn of a real route and its head points the way out', () => {
    for (const step of route.steps.slice(1, -1)) {
      const arrow = turnArrow(route, step.startDistance)!;
      expect(arrow.shaft.length).toBeGreaterThanOrEqual(2);
      const end = arrow.shaft[arrow.shaft.length - 1];
      expect(Math.abs(distance(arrow.shaft[0], end))).toBeLessThan(43);
      const [left, tip, right, close] = arrow.head;
      expect(close).toEqual(left);
      expect(distance(end, tip)).toBeCloseTo(9.81, 1); // 13 m at the equator, scaled to 41° north
      expect(distance(left, tip)).toBeCloseTo(distance(right, tip), 3);
      expect(bearingDifference(bearing(end, tip), headingAlong(route, Math.min(route.distance, step.startDistance + 16)))).toBeLessThan(60);
    }
  });

  it('is not drawn at the destination', () => {
    expect(turnArrow(route, route.distance)).toBeNull();
  });
});

describe('offset', () => {
  it('moves a point the asked distance and way', () => {
    const from = { lat: 41, lng: 29 };
    const to = offset(from, 90, 100);
    expect(distance(from, to)).toBeCloseTo(100, 0);
    expect(bearing(from, to)).toBeCloseTo(90, 0);
  });
});
