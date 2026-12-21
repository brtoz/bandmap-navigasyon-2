import type { LatLng } from '@/types';

const EARTH_RADIUS_M = 6371008.8;
const RAD = Math.PI / 180;

/** Great-circle distance in metres. */
export function distance(a: LatLng, b: LatLng): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b, degrees clockwise from north, 0..360. */
export function bearing(a: LatLng, b: LatLng): number {
  const y = Math.sin((b.lng - a.lng) * RAD) * Math.cos(b.lat * RAD);
  const x =
    Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) -
    Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((b.lng - a.lng) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

export function interpolate(a: LatLng, b: LatLng, t: number): LatLng {
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
}

/** Distance from the first point to every point of a line; the first entry is 0. */
export function cumulativeDistances(line: LatLng[]): number[] {
  const out = new Array<number>(line.length);
  let total = 0;
  for (let i = 0; i < line.length; i++) {
    if (i > 0) total += distance(line[i - 1], line[i]);
    out[i] = total;
  }
  return out;
}

export interface SegmentProjection {
  point: LatLng;
  /** Position along the segment, 0 at a and 1 at b. */
  t: number;
  /** Distance in metres from p to the projected point. */
  distance: number;
}

/**
 * Closest point to p on the segment a-b. Uses a local flat projection, which is accurate to
 * well under a metre for the segment lengths found in road geometry.
 */
export function projectOnSegment(p: LatLng, a: LatLng, b: LatLng): SegmentProjection {
  const kx = Math.cos(a.lat * RAD) * RAD * EARTH_RADIUS_M;
  const ky = RAD * EARTH_RADIUS_M;
  const bx = (b.lng - a.lng) * kx;
  const by = (b.lat - a.lat) * ky;
  const px = (p.lng - a.lng) * kx;
  const py = (p.lat - a.lat) * ky;
  const len2 = bx * bx + by * by;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len2));
  const dx = px - bx * t;
  const dy = py - by * t;
  return { point: interpolate(a, b, t), t, distance: Math.sqrt(dx * dx + dy * dy) };
}

/** The point a given distance along a line, with the index of the segment it lies on. */
export function pointAlong(
  line: LatLng[],
  cumulative: number[],
  along: number,
): { point: LatLng; segment: number } {
  const last = line.length - 1;
  if (along <= 0) return { point: line[0], segment: 0 };
  if (along >= cumulative[last]) return { point: line[last], segment: Math.max(0, last - 1) };
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid] <= along) lo = mid;
    else hi = mid;
  }
  const span = cumulative[lo + 1] - cumulative[lo];
  const t = span === 0 ? 0 : (along - cumulative[lo]) / span;
  return { point: interpolate(line[lo], line[lo + 1], t), segment: lo };
}

/** Smallest absolute difference between two bearings, 0..180. */
export function bearingDifference(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}
