import type { LatLng, NavigationRoute, TravelMode } from '@/types';
import { bearing, distance, pointAlong } from '@/utils/geo';

/** Closest view per travel mode: about 300 m of road ahead on a phone when driving. */
const CLOSE_ZOOM: Record<TravelMode, number> = { driving: 17.9, cycling: 18.2, walking: 18.6 };
const FAST_KMH = 50;
const FASTEST_KMH = 120;
const FAR_ZOOM = 16.3;
/** From this close to a turn the map is at its closest whatever the speed. */
const TURN_NEAR_M = 80;
const TURN_FAR_M = 300;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/**
 * Zoom of the map that follows the traveller: close in town and at turns, wider at speed so the
 * driver sees as many seconds ahead. In steps of 0.1, so small speed changes do not move it.
 */
export function followZoom(mode: TravelMode, kmh: number, distanceToManeuver: number): number {
  const close = CLOSE_ZOOM[mode];
  if (mode !== 'driving') return close;
  const cruising = close - (close - FAR_ZOOM) * clamp01((kmh - FAST_KMH) / (FASTEST_KMH - FAST_KMH));
  const near = 1 - clamp01((distanceToManeuver - TURN_NEAR_M) / (TURN_FAR_M - TURN_NEAR_M));
  return Math.round((cruising + (close - cruising) * near) * 10) / 10;
}

/**
 * Direction the road takes around a point of the route, from a few metres behind to a little
 * ahead. Steadier than the direction of the single piece of line the traveller is on, which
 * jumps at every vertex.
 */
export function headingAlong(route: NavigationRoute, along: number): number {
  const at = (d: number) => pointAlong(route.geometry, route.cumulative, d).point;
  const a = at(Math.max(0, along - 4));
  const b = at(Math.min(route.distance, along + 12));
  if (distance(a, b) >= 2) return bearing(a, b);
  // A hairpin, or a route of no length: the piece of line itself.
  const { segment } = pointAlong(route.geometry, route.cumulative, along);
  return bearing(route.geometry[segment], route.geometry[Math.min(segment + 1, route.geometry.length - 1)]);
}

/**
 * Where the shown position should be when the next fix is due, `seconds` from now: ahead of the
 * last fix by the distance covered meanwhile, so that the arrow keeps up with the traveller
 * instead of running one fix behind.
 * @param shown where the arrow is now, @param pace metres a second along the route
 */
export function glideTarget(shown: number, fix: number, pace: number, seconds: number, end: number): number {
  const ahead = pace < 0.5 ? 0 : Math.min(40, pace * Math.min(seconds, 1.5));
  const target = Math.min(end, fix + ahead);
  // While braking the arrow is a little too far: it waits rather than driving backwards.
  if (target < shown && pace >= 0.5 && shown - target < 25) return shown;
  return target;
}

/** Turns part of the way from one direction to another, the short way round. */
export function glideHeading(from: number, to: number, share: number): number {
  const turn = ((to - from + 540) % 360) - 180;
  if (Math.abs(turn) < 0.3) return to;
  return (from + turn * share + 360) % 360;
}

const METRES_PER_DEGREE = 111_195;

/** A point some metres away in a compass direction; flat-earth, for short distances. */
export function offset(from: LatLng, degrees: number, metres: number): LatLng {
  const rad = (degrees * Math.PI) / 180;
  return {
    lat: from.lat + (Math.cos(rad) * metres) / METRES_PER_DEGREE,
    lng: from.lng + (Math.sin(rad) * metres) / (METRES_PER_DEGREE * Math.cos((from.lat * Math.PI) / 180)),
  };
}

export interface TurnArrow {
  /** The road through the turn. */
  shaft: LatLng[];
  /** The arrowhead, a closed triangle. */
  head: LatLng[];
}

const SHAFT_BEFORE_M = 22;
const SHAFT_AFTER_M = 20;
/** Size of the arrowhead at the equator; map scale shrinks with latitude, and it with it. */
const HEAD_LENGTH_M = 13;
const HEAD_HALF_WIDTH_M = 9.5;

/** The white arrow drawn on the road through a maneuver, pointing the way out of it. */
export function turnArrow(route: NavigationRoute, maneuverAlong: number): TurnArrow | null {
  const from = Math.max(0, maneuverAlong - SHAFT_BEFORE_M);
  const to = Math.min(route.distance, maneuverAlong + SHAFT_AFTER_M);
  // The destination has no way out to point at.
  if (to - maneuverAlong < 5) return null;
  const at = (d: number) => pointAlong(route.geometry, route.cumulative, d).point;
  const end = at(to);
  const back = at(to - 5);
  if (distance(back, end) < 1) return null;
  const heading = bearing(back, end);
  const scale = Math.cos((end.lat * Math.PI) / 180);
  const shaft = [at(from)];
  for (let i = 0; i < route.geometry.length; i++) {
    if (route.cumulative[i] <= from) continue;
    if (route.cumulative[i] >= to) break;
    shaft.push(route.geometry[i]);
  }
  shaft.push(end);
  const left = offset(end, heading - 90, HEAD_HALF_WIDTH_M * scale);
  return {
    shaft,
    head: [left, offset(end, heading, HEAD_LENGTH_M * scale), offset(end, heading + 90, HEAD_HALF_WIDTH_M * scale), left],
  };
}
