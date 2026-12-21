import type { NavigationRoute, TravelMode } from '@/types';

import { RoutingError, type RouteDetails, type RouteRequest, type RoutingProvider } from './RoutingProvider';

/**
 * Asks the first service and, when it cannot be reached or answers nonsense, the next one.
 * "No route between these places" is an answer, not a failure, and is passed on as it is.
 * A service that failed is skipped for a while, so a dead server does not slow every request.
 */
export class FallbackRoutingProvider implements RoutingProvider {
  readonly modes: readonly TravelMode[];
  private failedAt = new Map<RoutingProvider, number>();

  constructor(
    private providers: RoutingProvider[],
    private cooldownMs = 120_000,
    private now: () => number = Date.now,
  ) {
    this.modes = (['driving', 'cycling', 'walking'] as const).filter((m) => providers.some((p) => p.modes.includes(m)));
  }

  get name(): string {
    return this.providers.map((p) => p.name).join(' / ');
  }

  async getRoutes(request: RouteRequest): Promise<NavigationRoute[]> {
    const able = this.providers.filter((p) => p.modes.includes(request.mode));
    if (able.length === 0) throw new RoutingError(`No routing service handles ${request.mode}`, 'unsupported_mode');
    const healthy = able.filter((p) => Math.abs(this.now() - (this.failedAt.get(p) ?? -Infinity)) >= this.cooldownMs);
    // When every service failed recently, try them all again rather than give up unasked.
    const order = healthy.length > 0 ? healthy : able;
    let lastError: unknown;
    for (const provider of order) {
      try {
        const routes = await provider.getRoutes(request);
        this.failedAt.delete(provider);
        return routes;
      } catch (e) {
        if (!(e instanceof RoutingError) || e.kind === 'no_route') throw e;
        // A trip this service finds too long says nothing about its health.
        if (e.kind !== 'too_far') this.failedAt.set(provider, this.now());
        lastError = e;
      }
    }
    throw lastError;
  }

  async getRouteDetails(route: NavigationRoute, signal?: AbortSignal): Promise<RouteDetails | null> {
    const provider = this.providers.find((p) => p.name === route.provider);
    return provider?.getRouteDetails ? provider.getRouteDetails(route, signal) : null;
  }
}
