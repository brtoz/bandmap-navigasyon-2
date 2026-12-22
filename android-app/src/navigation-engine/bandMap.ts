import type { LatLng, NavigationRoute, TravelMode } from '@/types';
import { pointAlong } from '@/utils/geo';

/**
 * The band's map view, in band pixels. The band cannot draw a real map (it has no canvas), so
 * the phone sends the shape of the route ahead and the band plots it with dots.
 */
export interface BandMap {
  /** Route polyline as x0,y0,x1,y1,… */
  r: number[];
  /** Side-road stubs as x0,y0,x1,y1 per stub, flattened. */
  s?: number[];
  /** Where the next maneuver happens, when it is inside the view. */
  m?: [number, number];
  /**
   * The turn drawn as an arrow over the road: a short line through the maneuver point as x,y
   * pairs, ending where the arrowhead goes.
   */
  w?: number[];
  /** Direction of that arrowhead in sixteenths of a turn, 0 = up, clockwise. */
  a?: number;
  /** Buildings as x,y,width,height boxes, flattened. */
  b?: number[];
  /** Pixels a second the road moves towards the traveller; the band glides the map until the next message. */
  g?: number;
}

/**
 * The map on the band: the full 212 px width and the 360 px above the instruction panel, with
 * the traveller near the bottom.
 */
export const BAND_MAP = { width: 212, height: 360, userX: 106, userY: 300 } as const;

/** Metres per band pixel in normal travel: about 330 m of road ahead when driving, 120 m on foot. */
export const METRES_PER_PIXEL: Record<TravelMode, number> = { driving: 1.1, cycling: 0.7, walking: 0.4 };

/**
 * The scale for the moment: closer at a turn, wider on a fast road. `previous` is the scale in
 * use, so that a speed or distance hovering around a limit does not flip the map back and forth.
 */
export function bandScale(mode: TravelMode, kmh: number, distanceToManeuver: number, previous?: number): number {
  const normal = METRES_PER_PIXEL[mode];
  const near = Math.round(normal * 0.65 * 100) / 100;
  const wide = mode === 'driving' ? 2 : normal;
  const nearLimit = (mode === 'driving' ? 130 : 60) * (previous === near ? 1.3 : 1);
  if (distanceToManeuver <= nearLimit) return near;
  if (mode === 'driving' && kmh >= (previous === wide ? 70 : 85)) return wide;
  return normal;
}

const BEHIND_PX = 44;
/** Road and buildings are sent this far above the box too, for when the map glides down. */
const ABOVE_PX = 36;
const MAX_VERTICES = 18;
const MAX_STUBS = 8;
const STUB_PX = 34;
const MAX_BUILDINGS = 26;
/** How far before and after the maneuver point the turn arrow runs, in pixels. */
const ARROW_BEFORE_PX = 38;
const ARROW_AFTER_PX = 44;
const RAD = Math.PI / 180;
const EARTH_RADIUS_M = 6371008.8;

/**
 * Heading-up projection around the traveller: the direction of travel points to the top of the
 * band. Returns band pixels inside the map box (not yet clipped).
 */
function projector(origin: LatLng, bearing: number, metresPerPixel: number) {
  const cos = Math.cos(bearing * RAD);
  const sin = Math.sin(bearing * RAD);
  const kx = Math.cos(origin.lat * RAD) * RAD * EARTH_RADIUS_M;
  const ky = RAD * EARTH_RADIUS_M;
  return (p: LatLng): [number, number] => {
    const east = (p.lng - origin.lng) * kx;
    const north = (p.lat - origin.lat) * ky;
    const right = east * cos - north * sin;
    const forward = east * sin + north * cos;
    return [BAND_MAP.userX + right / metresPerPixel, BAND_MAP.userY - forward / metresPerPixel];
  };
}

/** Ramer-Douglas-Peucker: drops vertices that move the line by less than `tolerance` pixels. */
function simplify(points: [number, number][], tolerance: number): [number, number][] {
  if (points.length <= 2) return points;
  const [ax, ay] = points[0];
  const [bx, by] = points[points.length - 1];
  const length = Math.hypot(bx - ax, by - ay);
  let worst = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i];
    const d = length === 0 ? Math.hypot(px - ax, py - ay) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length;
    if (d > worst) {
      worst = d;
      index = i;
    }
  }
  if (worst <= tolerance) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}

const inBox = ([x, y]: [number, number], margin: number) =>
  x >= -margin && x <= BAND_MAP.width + margin && y >= -margin && y <= BAND_MAP.height + margin;

/**
 * Builds the band's map for a position on the route.
 * @param along distance travelled along the route, in metres
 * @param bearing direction of travel, degrees clockwise from north
 * @param maneuverAlong distance along the route of the next maneuver, when there is one
 */
export function buildBandMap(
  route: NavigationRoute,
  along: number,
  bearing: number,
  maneuverAlong?: number,
  /** Outlines of buildings around the traveller, when the phone has them. */
  buildings?: { ring: LatLng[] }[],
  /** Metres per band pixel. */
  scale: number = METRES_PER_PIXEL[route.mode],
): BandMap {
  const origin = pointAlong(route.geometry, route.cumulative, along).point;
  const project = projector(origin, bearing, scale);

  // The stretch of route that can appear in the box: a little behind, and as far ahead as the
  // box's diagonal, since the road may leave through a side.
  const from = Math.max(0, along - BEHIND_PX * scale);
  const to = Math.min(route.distance, along + Math.hypot(BAND_MAP.userY, BAND_MAP.width) * scale * 1.2);
  const stretch: [number, number][] = [project(pointAlong(route.geometry, route.cumulative, from).point)];
  for (let i = 0; i < route.geometry.length; i++) {
    if (route.cumulative[i] <= from) continue;
    if (route.cumulative[i] >= to) break;
    stretch.push(project(route.geometry[i]));
  }
  stretch.push(project(pointAlong(route.geometry, route.cumulative, to).point));

  // Stop at the first vertex outside the box and the strip above it (keeping it, so the line
  // runs to the edge).
  const visible: [number, number][] = [];
  for (const p of stretch) {
    visible.push(p);
    if (visible.length > 1 && !inBox([p[0], p[1] < 0 ? p[1] + ABOVE_PX : p[1]], 0) && !inBox(p, 0)) break;
  }
  let line = simplify(visible, 1.5);
  for (let tolerance = 3; line.length > MAX_VERTICES; tolerance += 2) line = simplify(visible, tolerance);

  const map: BandMap = { r: line.flatMap(([x, y]) => [Math.round(x), Math.round(y)]) };

  const stubs: number[] = [];
  for (const crossing of route.crossings) {
    if (crossing.along < from || crossing.along > to) continue;
    const at = project(crossing.location);
    if (!inBox(at, 0)) continue;
    for (const side of crossing.sideRoads) {
      if (stubs.length >= MAX_STUBS * 4) break;
      // Screen direction of a compass bearing once the map is turned heading-up.
      const turn = (side - bearing) * RAD;
      stubs.push(
        Math.round(at[0]),
        Math.round(at[1]),
        Math.round(at[0] + Math.sin(turn) * STUB_PX),
        Math.round(at[1] - Math.cos(turn) * STUB_PX),
      );
    }
  }
  if (stubs.length > 0) map.s = stubs;

  if (maneuverAlong !== undefined && maneuverAlong > along && maneuverAlong <= to) {
    const at = project(pointAlong(route.geometry, route.cumulative, maneuverAlong).point);
    if (inBox(at, -6)) {
      map.m = [Math.round(at[0]), Math.round(at[1])];
      // The arrow follows the road through the turn and points the way out of it.
      const before = project(pointAlong(route.geometry, route.cumulative, Math.max(along, maneuverAlong - ARROW_BEFORE_PX * scale)).point);
      const after = project(pointAlong(route.geometry, route.cumulative, Math.min(route.distance, maneuverAlong + ARROW_AFTER_PX * scale)).point);
      const dx = after[0] - at[0];
      const dy = after[1] - at[1];
      if (Math.hypot(dx, dy) >= 6) {
        map.w = [before, at, after].flatMap(([x, y]) => [Math.round(x), Math.round(y)]);
        map.a = ((Math.round(Math.atan2(dx, -dy) / (Math.PI / 8)) % 16) + 16) % 16;
      }
    }
  }

  if (buildings && buildings.length > 0) {
    // With the map turned to the direction of travel, buildings along the road line up with
    // the screen, so each one is sent as the box around its outline. The band can only draw
    // upright boxes.
    const boxes: { x: number; y: number; w: number; h: number }[] = [];
    for (const building of buildings) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of building.ring) {
        const [x, y] = project(p);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      // Clip to the map and leave a pixel between neighbours.
      const x0 = Math.max(0, Math.round(minX) + 1);
      const y0 = Math.max(-ABOVE_PX, Math.round(minY) + 1);
      const x1 = Math.min(BAND_MAP.width, Math.round(maxX) - 1);
      const y1 = Math.min(BAND_MAP.height, Math.round(maxY) - 1);
      const w = x1 - x0;
      const h = y1 - y0;
      // Skip specks, and outlines so large they would cover the map rather than describe it.
      if (w < 5 || h < 5 || w * h > BAND_MAP.width * BAND_MAP.height * 0.3) continue;
      boxes.push({ x: x0, y: y0, w, h });
    }
    boxes.sort((p, q) => q.w * q.h - p.w * p.h);
    const kept = boxes.slice(0, MAX_BUILDINGS);
    if (kept.length > 0) map.b = kept.flatMap((k) => [k.x, k.y, k.w, k.h]);
  }
  return map;
}
