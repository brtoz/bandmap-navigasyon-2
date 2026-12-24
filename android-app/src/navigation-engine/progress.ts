import type { LatLng, NavigationRoute } from '@/types';
import { bearing, bearingDifference, projectOnSegment } from '@/utils/geo';

export interface RouteProgress {
  /** Closest point on the route. */
  point: LatLng;
  /** Index of the geometry segment the point lies on. */
  segment: number;
  /** Distance in metres from the route start to the point. */
  along: number;
  /** Distance in metres from the fix to the point. */
  lateral: number;
  /** Bearing of the route at the point. */
  bearing: number;
}

/** A traveller whose heading differs from the road's by more than this goes the other way, in degrees. */
const OPPOSED_DEG = 120;

export function isOpposed(heading: number, routeBearing: number): boolean {
  return Math.abs(bearingDifference(heading, routeBearing)) > OPPOSED_DEG;
}

/**
 * Snaps a fix onto the route. When `near` is given, only the stretch of route between
 * `near - back` and `near + ahead` metres is searched. That keeps the position from jumping to
 * another part of a route that crosses or doubles back on itself. When `heading` is given, only
 * stretches that do not run against it count; `lateral` is Infinity when there is none.
 */
export function snapToRoute(
  route: NavigationRoute,
  fix: LatLng,
  window?: { near: number; back: number; ahead: number },
  heading?: number,
): RouteProgress {
  const { geometry, cumulative } = route;
  const from = window ? window.near - window.back : -Infinity;
  const to = window ? window.near + window.ahead : Infinity;
  let best: RouteProgress | null = null;
  for (let i = 0; i < geometry.length - 1; i++) {
    if (cumulative[i + 1] < from) continue;
    if (cumulative[i] > to) break;
    const p = projectOnSegment(fix, geometry[i], geometry[i + 1]);
    if (best === null || p.distance < best.lateral) {
      if (heading !== undefined && isOpposed(heading, bearing(geometry[i], geometry[i + 1]))) continue;
      best = {
        point: p.point,
        segment: i,
        along: cumulative[i] + (cumulative[i + 1] - cumulative[i]) * p.t,
        lateral: p.distance,
        bearing: bearing(geometry[i], geometry[i + 1]),
      };
    }
  }
  if (best === null) {
    // A degenerate route (one point) or an empty window: fall back to the whole route.
    if (window && heading === undefined) return snapToRoute(route, fix);
    return { point: geometry[0], segment: 0, along: 0, lateral: Infinity, bearing: 0 };
  }
  return best;
}

/** Index of the step that contains the given distance along the route. */
export function stepIndexAt(route: NavigationRoute, along: number): number {
  const { steps } = route;
  let index = 0;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].startDistance <= along + 0.5) index = i;
    else break;
  }
  return index;
}
