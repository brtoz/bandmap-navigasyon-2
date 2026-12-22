import { WALKING_KMH } from '@/config';
import type { LatLng, ManeuverType, NavigationRoute, RouteCrossing, RouteStep, SpeedLimitSpan, TravelMode } from '@/types';
import { cumulativeDistances } from '@/utils/geo';
import { decodePolyline } from '@/utils/polyline';

import { isAbort, Throttle } from '../throttle';
import { withTimeout } from '../timeout';
import { RoutingError, type RouteDetails, type RouteRequest, type RoutingProvider } from './RoutingProvider';

interface ValhallaManeuver {
  type: number;
  street_names?: string[];
  begin_street_names?: string[];
  /** Seconds. */
  time: number;
  /** In the request's units; this provider always asks for kilometres. */
  length: number;
  begin_shape_index: number;
  end_shape_index: number;
  roundabout_exit_count?: number;
}

interface ValhallaTrip {
  legs: { maneuvers: ValhallaManeuver[]; shape: string }[];
  summary: { time: number; length: number };
}

export interface ValhallaRouteResponse {
  trip?: ValhallaTrip;
  alternates?: { trip: ValhallaTrip }[];
  error_code?: number;
  error?: string;
}

interface ValhallaIntersectingEdge {
  begin_heading?: number;
  use?: string;
  /** Left out by the server when the edge cannot be travelled that way. */
  driveability?: string;
  walkability?: string;
  cyclability?: string;
}

interface ValhallaEdge {
  begin_shape_index: number;
  end_shape_index: number;
  /** km/h, or the string "unlimited". Missing where OpenStreetMap has no limit tagged. */
  speed_limit?: number | string;
  end_node?: { intersecting_edges?: ValhallaIntersectingEdge[] };
}

export interface ValhallaTraceResponse {
  edges?: ValhallaEdge[];
  error?: string;
}

const ROUNDABOUT_ENTER = 26;
const ROUNDABOUT_EXIT = 27;

/** Valhalla's numbered maneuver types (see its API reference) mapped onto BandMap's set. */
const MANEUVER_BY_TYPE: Record<number, ManeuverType> = {
  1: 'depart', 2: 'depart', 3: 'depart',
  4: 'arrive', 5: 'arrive', 6: 'arrive',
  7: 'straight', 8: 'straight',
  9: 'slight_right', 10: 'turn_right', 11: 'sharp_right',
  12: 'uturn', 13: 'uturn',
  14: 'sharp_left', 15: 'turn_left', 16: 'slight_left',
  17: 'straight', 18: 'slight_right', 19: 'slight_left', // ramps
  20: 'slight_right', 21: 'slight_left', // motorway exits
  22: 'straight', 23: 'slight_right', 24: 'slight_left', // keep at a fork
  25: 'straight', // merge
  [ROUNDABOUT_ENTER]: 'roundabout', [ROUNDABOUT_EXIT]: 'roundabout',
  37: 'slight_right', 38: 'slight_left', // merge right / left
};

export function classifyValhallaManeuver(type: number): ManeuverType {
  // Ferries, lifts, stairs, building entrances and anything newer: carry on along the line.
  return MANEUVER_BY_TYPE[type] ?? 'straight';
}

/** Converts one Valhalla trip into a NavigationRoute. Shape indices carry over unchanged. */
export function convertValhallaTrip(trip: ValhallaTrip, mode: TravelMode, id: string, provider: string): NavigationRoute {
  const geometry: LatLng[] = [];
  const maneuvers: { m: ValhallaManeuver; offset: number }[] = [];
  for (const leg of trip.legs ?? []) {
    const points = decodePolyline(leg.shape ?? '', 6);
    // Consecutive legs share their joining point.
    const offset = geometry.length > 0 ? geometry.length - 1 : 0;
    geometry.push(...(geometry.length > 0 ? points.slice(1) : points));
    for (const m of leg.maneuvers ?? []) maneuvers.push({ m, offset });
  }
  if (geometry.length < 2 || maneuvers.length === 0) {
    throw new RoutingError('The routing service returned a route without geometry', 'bad_response');
  }
  const cumulative = cumulativeDistances(geometry);
  const steps: RouteStep[] = [];
  for (const { m, offset } of maneuvers) {
    const startIndex = Math.min(geometry.length - 1, Math.max(0, m.begin_shape_index + offset));
    const name = m.street_names?.[0] ?? '';
    const previous = steps[steps.length - 1];
    if (m.type === ROUNDABOUT_EXIT && previous?.maneuver.type === 'roundabout') {
      // Valhalla describes a roundabout as "enter" then "exit". For the traveller it is one
      // instruction: take exit N onto the road the exit leads to.
      previous.name = name;
      previous.distance += m.length * 1000;
      previous.duration += m.time;
      continue;
    }
    steps.push({
      maneuver: {
        type: classifyValhallaManeuver(m.type),
        location: geometry[startIndex],
        ...(m.roundabout_exit_count !== undefined ? { exit: m.roundabout_exit_count } : {}),
      },
      name,
      distance: m.length * 1000,
      duration: m.time,
      startIndex,
      startDistance: cumulative[startIndex],
    });
  }
  return {
    id,
    mode,
    origin: geometry[0],
    destination: geometry[geometry.length - 1],
    distance: cumulative[cumulative.length - 1],
    duration: trip.summary.time,
    geometry,
    cumulative,
    steps,
    crossings: [],
    provider,
  };
}

/** Which of an intersecting edge's access fields says the traveller could turn into it. */
const ACCESS_FIELD: Record<TravelMode, 'driveability' | 'cyclability' | 'walkability'> = {
  driving: 'driveability',
  cycling: 'cyclability',
  walking: 'walkability',
};

/** Never drawn as side roads: they clutter the small map and are not roads one turns into. */
const IGNORED_USES = new Set(['pedestrian_crossing', 'sidewalk', 'steps', 'elevator', 'escalator']);

/**
 * Reads speed limits and side roads out of a trace_attributes answer for the route's own shape.
 * Edge shape indices refer to the same points as the route geometry.
 */
export function convertValhallaTrace(trace: ValhallaTraceResponse, route: NavigationRoute): RouteDetails {
  const last = route.geometry.length - 1;
  const access = ACCESS_FIELD[route.mode];
  const crossings: RouteCrossing[] = [];
  const speedLimits: SpeedLimitSpan[] = [];
  // Posted limits are for motor traffic; showing them to someone on foot would only mislead.
  const limitsApply = route.mode === 'driving';
  for (const edge of trace.edges ?? []) {
    const begin = edge.begin_shape_index;
    const end = edge.end_shape_index;
    if (!Number.isInteger(begin) || !Number.isInteger(end) || begin < 0 || end > last || begin > end) continue;

    // "unlimited" (some motorways) is posted information too: 0, so that no estimate is shown there.
    const limit = edge.speed_limit === 'unlimited' ? 0 : typeof edge.speed_limit === 'number' && edge.speed_limit > 0 ? edge.speed_limit : null;
    if (limitsApply && limit !== null && end > begin) {
      const kmh = Math.round(limit);
      const from = route.cumulative[begin];
      const to = route.cumulative[end];
      const previous = speedLimits[speedLimits.length - 1];
      if (previous && previous.kmh === kmh && from - previous.to < 1) previous.to = to;
      else speedLimits.push({ from, to, kmh });
    }

    if (end >= last) continue; // the destination is not a junction to draw
    const sideRoads: number[] = [];
    for (const side of edge.end_node?.intersecting_edges ?? []) {
      if (typeof side.begin_heading !== 'number') continue;
      if (side.use !== undefined && IGNORED_USES.has(side.use)) continue;
      const allowed = side[access];
      // "backward" is a one-way road that only leads into the junction.
      if (allowed !== 'forward' && allowed !== 'both') continue;
      sideRoads.push(side.begin_heading);
    }
    if (sideRoads.length > 0) crossings.push({ location: route.geometry[end], along: route.cumulative[end], sideRoads });
  }
  return { crossings, speedLimits };
}

export interface ValhallaOptions {
  /** Server address without a trailing slash. */
  baseUrl: string;
  /** Language of the server's texts, e.g. "tr-TR". Only affects fields BandMap does not show. */
  language?: string;
  userAgent?: string;
  /** Minimum time between two requests. The FOSSGIS server allows one request a second. */
  minIntervalMs?: number;
  /** How long to wait for an answer before giving up on the server. */
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  throttle?: Throttle;
}

const COSTING: Record<TravelMode, string> = { driving: 'auto', cycling: 'bicycle', walking: 'pedestrian' };

/** The trip is longer than the server allows for this travel mode (100 km on foot, for one). */
const TOO_FAR_CODE = 154;

/** Valhalla error codes that mean "no path", as opposed to a broken request or server. */
const NO_ROUTE_CODES = new Set([170, 171, 442]);

/**
 * Valhalla HTTP API. `/route` gives the route and its maneuvers; `/trace_attributes` over the
 * same shape gives posted speed limits and the roads that branch off at each junction.
 */
export class ValhallaRoutingProvider implements RoutingProvider {
  readonly name = 'Valhalla';
  readonly modes: readonly TravelMode[] = ['driving', 'cycling', 'walking'];
  private counter = 0;
  private throttle: Throttle;
  /** The encoded shape of each recent route, to ask for its details without re-encoding. */
  private shapes = new Map<string, string>();

  constructor(private options: ValhallaOptions) {
    this.throttle = options.throttle ?? new Throttle(options.minIntervalMs ?? 1000);
  }

  async getRoutes(request: RouteRequest): Promise<NavigationRoute[]> {
    const { origin, destination } = request;
    const from: Record<string, number> = { lat: origin.lat, lon: origin.lng };
    if (request.heading !== undefined && Number.isFinite(request.heading)) {
      from.heading = ((Math.round(request.heading) % 360) + 360) % 360;
      from.heading_tolerance = 45;
    }
    const body = {
      locations: [from, { lat: destination.lat, lon: destination.lng }],
      costing: COSTING[request.mode],
      ...(request.mode === 'walking' ? { costing_options: { pedestrian: { walking_speed: WALKING_KMH } } } : {}),
      // Pinned: lengths and speed limits follow the request's units.
      units: 'kilometers',
      directions_type: 'maneuvers',
      ...(this.options.language ? { language: this.options.language } : {}),
      ...(request.alternatives ? { alternates: 2 } : {}),
    };
    const answer = (await this.post('/route', body, request.signal)) as ValhallaRouteResponse;
    if (!answer.trip) {
      if (answer.error_code !== undefined && NO_ROUTE_CODES.has(answer.error_code)) {
        throw new RoutingError('No route was found between these two places', 'no_route');
      }
      if (answer.error_code === TOO_FAR_CODE) throw new RoutingError('The trip is too long for this service', 'too_far');
      throw new RoutingError(answer.error ?? 'The routing service sent an unexpected answer', 'bad_response');
    }
    const trips = [answer.trip, ...(answer.alternates ?? []).map((a) => a.trip).filter(Boolean)];
    const routes: NavigationRoute[] = [];
    for (const trip of trips) {
      try {
        const route = convertValhallaTrip(trip, request.mode, `valhalla-${Date.now()}-${this.counter++}`, this.name);
        if (trip.legs.length === 1) this.remember(route.id, trip.legs[0].shape);
        routes.push(route);
      } catch (e) {
        // A broken alternative is dropped; a broken best route is an error.
        if (routes.length === 0) throw e;
      }
    }
    return routes;
  }

  async getRouteDetails(route: NavigationRoute, signal?: AbortSignal): Promise<RouteDetails | null> {
    const shape = this.shapes.get(route.id);
    if (!shape) return null;
    const body = {
      encoded_polyline: shape,
      // The shape is the router's own output, so its edges are walked exactly, not re-matched.
      shape_match: 'edge_walk',
      costing: COSTING[route.mode],
      units: 'kilometers',
      filters: {
        action: 'include',
        attributes: [
          'edge.speed_limit',
          'edge.begin_shape_index',
          'edge.end_shape_index',
          'node.intersecting_edge.begin_heading',
          'node.intersecting_edge.use',
          'node.intersecting_edge.driveability',
          'node.intersecting_edge.cyclability',
          'node.intersecting_edge.walkability',
        ],
      },
    };
    const answer = (await this.post('/trace_attributes', body, signal)) as ValhallaTraceResponse;
    if (!Array.isArray(answer.edges)) return null;
    return convertValhallaTrace(answer, route);
  }

  private remember(id: string, shape: string): void {
    this.shapes.set(id, shape);
    if (this.shapes.size > 8) this.shapes.delete(this.shapes.keys().next().value as string);
  }

  private post(path: string, body: unknown, signal?: AbortSignal): Promise<unknown> {
    return this.throttle.run(async () => {
      try {
        return await withTimeout(this.options.timeoutMs ?? 10_000, signal, async (requestSignal) => {
          const response = await (this.options.fetchImpl ?? fetch)(`${this.options.baseUrl}${path}`, {
            method: 'POST',
            signal: requestSignal,
            headers: {
              'Content-Type': 'application/json',
              ...(this.options.userAgent ? { 'User-Agent': this.options.userAgent } : {}),
            },
            body: JSON.stringify(body),
          });
          try {
            // Errors also arrive as JSON ({error_code, error}) with a 4xx status.
            return (await response.json()) as unknown;
          } catch (e) {
            if (isAbort(e)) throw e;
            throw new RoutingError(`The routing service answered with status ${response.status}`, 'bad_response');
          }
        });
      } catch (e) {
        if (isAbort(e) || e instanceof RoutingError) throw e;
        throw new RoutingError('Could not reach the routing service', 'network');
      }
    }, signal);
  }
}
