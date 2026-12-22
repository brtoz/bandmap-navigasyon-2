import { WALKING_KMH } from '@/config';
import type { LatLng, ManeuverType, NavigationRoute, RouteCrossing, RouteStep, TravelMode } from '@/types';
import { cumulativeDistances } from '@/utils/geo';

import { isAbort, Throttle } from '../throttle';
import { withTimeout } from '../timeout';
import { RoutingError, type RouteRequest, type RoutingProvider } from './RoutingProvider';

interface OsrmManeuver {
  type: string;
  modifier?: string;
  exit?: number;
  location: [number, number];
}

interface OsrmIntersection {
  location: [number, number];
  bearings: number[];
  in?: number;
  out?: number;
}

interface OsrmStep {
  intersections?: OsrmIntersection[];
  maneuver: OsrmManeuver;
  name: string;
  distance: number;
  duration: number;
  geometry: { coordinates: [number, number][] };
}

interface OsrmRoute {
  distance: number;
  duration: number;
  legs: { steps: OsrmStep[] }[];
}

export interface OsrmResponse {
  code: string;
  message?: string;
  routes?: OsrmRoute[];
}

const TURN_BY_MODIFIER: Record<string, ManeuverType> = {
  left: 'turn_left',
  right: 'turn_right',
  'slight left': 'slight_left',
  'slight right': 'slight_right',
  'sharp left': 'sharp_left',
  'sharp right': 'sharp_right',
  uturn: 'uturn',
  straight: 'straight',
};

/** Maps OSRM's maneuver type and modifier onto BandMap's maneuver set. */
export function classifyOsrmManeuver(m: Pick<OsrmManeuver, 'type' | 'modifier'>): ManeuverType {
  switch (m.type) {
    case 'depart':
      return 'depart';
    case 'arrive':
      return 'arrive';
    case 'roundabout':
    case 'rotary':
    case 'roundabout turn':
    case 'exit roundabout':
    case 'exit rotary':
      return 'roundabout';
    default:
      // turn, new name, continue, merge, fork, on ramp, off ramp, end of road, notification
      return (m.modifier && TURN_BY_MODIFIER[m.modifier]) || 'straight';
  }
}

const toLatLng = ([lng, lat]: [number, number]): LatLng => ({ lat, lng });

/**
 * Converts one OSRM route into a NavigationRoute. The route geometry is the step geometries
 * joined end to end, so every step knows exactly where on the line it begins.
 */
export function convertOsrmRoute(route: OsrmRoute, mode: TravelMode, id: string, provider: string): NavigationRoute {
  const geometry: LatLng[] = [];
  const pending: { step: OsrmStep; startIndex: number }[] = [];
  for (const leg of route.legs) {
    for (const step of leg.steps) {
      const coords = step.geometry.coordinates.map(toLatLng);
      const last = geometry[geometry.length - 1];
      const joins = last !== undefined && coords.length > 0 && last.lat === coords[0].lat && last.lng === coords[0].lng;
      const startIndex = joins ? geometry.length - 1 : geometry.length;
      geometry.push(...(joins ? coords.slice(1) : coords));
      pending.push({ step, startIndex });
    }
  }
  if (geometry.length < 2 || pending.length === 0) {
    throw new RoutingError('The routing service returned a route without geometry', 'bad_response');
  }
  const cumulative = cumulativeDistances(geometry);
  // OSRM's foot profile walks at 5 km/h and takes no other speed in the request.
  const pace = mode === 'walking' ? 5 / WALKING_KMH : 1;
  const steps: RouteStep[] = pending.map(({ step, startIndex }) => ({
    maneuver: {
      type: classifyOsrmManeuver(step.maneuver),
      location: toLatLng(step.maneuver.location),
      ...(step.maneuver.exit !== undefined ? { exit: step.maneuver.exit } : {}),
    },
    name: step.name,
    distance: step.distance,
    duration: step.duration * pace,
    startIndex,
    startDistance: cumulative[startIndex],
  }));
  const crossings: RouteCrossing[] = [];
  pending.forEach(({ step, startIndex }, i) => {
    // A step's intersections lie along its own stretch of geometry, in order.
    const endIndex = i + 1 < pending.length ? pending[i + 1].startIndex : geometry.length - 1;
    let cursor = startIndex;
    for (const junction of step.intersections ?? []) {
      const sideRoads = junction.bearings.filter((_, b) => b !== junction.in && b !== junction.out);
      if (sideRoads.length === 0) continue;
      const at = toLatLng(junction.location);
      while (cursor < endIndex && (geometry[cursor].lat !== at.lat || geometry[cursor].lng !== at.lng)) cursor++;
      crossings.push({ location: at, along: cumulative[cursor], sideRoads });
    }
  });
  return {
    id,
    mode,
    origin: geometry[0],
    destination: geometry[geometry.length - 1],
    // Measured along the geometry the engine navigates on, so progress and total always agree.
    distance: cumulative[cumulative.length - 1],
    duration: route.duration * pace,
    geometry,
    cumulative,
    steps,
    crossings,
    provider,
  };
}

export interface OsrmOptions {
  /** Base URL per travel mode, without a trailing slash. A mode without a URL is unsupported. */
  baseUrls: Partial<Record<TravelMode, string>>;
  fetchImpl?: typeof fetch;
  /** How long to wait for an answer before giving up on the server. */
  timeoutMs?: number;
  userAgent?: string;
  /** Shared with other providers that use the same operator's servers. */
  throttle?: Throttle;
}

const PROFILE: Record<TravelMode, string> = { driving: 'driving', cycling: 'cycling', walking: 'foot' };

/**
 * OSRM HTTP API (v5). The public demo server only hosts the car profile and is for light,
 * non-commercial testing; a released app needs its own server or a commercial host.
 */
export class OsrmRoutingProvider implements RoutingProvider {
  readonly name = 'OSRM';
  readonly modes: readonly TravelMode[];
  private counter = 0;

  private throttle: Throttle;

  constructor(private options: OsrmOptions) {
    this.throttle = options.throttle ?? new Throttle(1000);
    this.modes = (Object.keys(options.baseUrls) as TravelMode[]).filter((m) => options.baseUrls[m]);
  }

  async getRoutes(request: RouteRequest): Promise<NavigationRoute[]> {
    const base = this.options.baseUrls[request.mode];
    if (!base) throw new RoutingError(`No routing server is configured for ${request.mode}`, 'unsupported_mode');

    const { origin, destination } = request;
    const coords = `${origin.lng.toFixed(6)},${origin.lat.toFixed(6)};${destination.lng.toFixed(6)},${destination.lat.toFixed(6)}`;
    const params = [`overview=false`, `geometries=geojson`, `steps=true`, `alternatives=${request.alternatives ? 'true' : 'false'}`];
    if (request.heading !== undefined) {
      params.push(`bearings=${Math.round(request.heading) % 360},45;`);
    }
    const url = `${base}/route/v1/${PROFILE[request.mode]}/${coords}?${params.join('&')}`;

    let body: OsrmResponse;
    try {
      body = await this.throttle.run(() => withTimeout(this.options.timeoutMs ?? 10_000, request.signal, async (signal) => {
        const response = await (this.options.fetchImpl ?? fetch)(url, {
          signal,
          headers: this.options.userAgent ? { 'User-Agent': this.options.userAgent } : undefined,
        });
        try {
          return (await response.json()) as OsrmResponse;
        } catch (e) {
          if (isAbort(e)) throw e;
          throw new RoutingError(`The routing service answered with status ${response.status}`, 'bad_response');
        }
      }), request.signal);
    } catch (e) {
      if (isAbort(e) || e instanceof RoutingError) throw e;
      throw new RoutingError('Could not reach the routing service', 'network');
    }
    if (body.code === 'NoRoute' || body.code === 'NoSegment') {
      throw new RoutingError('No route was found between these two places', 'no_route');
    }
    if (body.code !== 'Ok' || !body.routes?.length) {
      throw new RoutingError(body.message ?? `The routing service answered "${body.code}"`, 'bad_response');
    }
    return body.routes.map((r) => convertOsrmRoute(r, request.mode, `osrm-${Date.now()}-${this.counter++}`, this.name));
  }
}
