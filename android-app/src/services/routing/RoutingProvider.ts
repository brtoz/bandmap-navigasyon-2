import type { LatLng, NavigationRoute, TravelMode } from '@/types';

export interface RouteRequest {
  origin: LatLng;
  destination: LatLng;
  mode: TravelMode;
  /** Direction of travel at the origin, so a reroute does not ask for a U-turn. */
  heading?: number;
  alternatives?: boolean;
  signal?: AbortSignal;
}

/** A routing service. Implementations: Valhalla and OSRM. */
export interface RoutingProvider {
  readonly name: string;
  /** Travel modes this service can route for. */
  readonly modes: readonly TravelMode[];
  /** Best route first. Throws RoutingError when no route can be produced. */
  getRoutes(request: RouteRequest): Promise<NavigationRoute[]>;
  /**
   * Adds what the service knows about the roads of a route it produced: posted speed limits and
   * side roads at junctions. Costs another request, so it is asked only for the route that is
   * actually driven. Resolves to null when there is nothing to add.
   */
  getRouteDetails?(route: NavigationRoute, signal?: AbortSignal): Promise<RouteDetails | null>;
}

export type RouteDetails = Pick<NavigationRoute, 'crossings' | 'speedLimits'>;

export class RoutingError extends Error {
  constructor(
    message: string,
    readonly kind: 'network' | 'no_route' | 'too_far' | 'unsupported_mode' | 'bad_response',
  ) {
    super(message);
    this.name = 'RoutingError';
  }
}
