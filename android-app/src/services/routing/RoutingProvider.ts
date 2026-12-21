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

/** A routing service. Implementations: OSRM today; Valhalla and GraphHopper can be added. */
export interface RoutingProvider {
  readonly name: string;
  /** Travel modes this service can route for. */
  readonly modes: readonly TravelMode[];
  /** Best route first. Throws RoutingError when no route can be produced. */
  getRoutes(request: RouteRequest): Promise<NavigationRoute[]>;
}

export class RoutingError extends Error {
  constructor(
    message: string,
    readonly kind: 'network' | 'no_route' | 'unsupported_mode' | 'bad_response',
  ) {
    super(message);
    this.name = 'RoutingError';
  }
}
