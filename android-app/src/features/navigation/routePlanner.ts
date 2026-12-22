import { routing } from '@/services';
import { RoutingError } from '@/services/routing/RoutingProvider';
import { useNavigation } from '@/store/navigationStore';
import type { LatLng, TravelMode } from '@/types';

let pending: AbortController | null = null;

/** Requests routes for the preview screen. A newer request cancels an older one. */
export async function planRoute(origin: LatLng, destination: LatLng, mode: TravelMode): Promise<void> {
  pending?.abort();
  const abort = new AbortController();
  pending = abort;
  const store = useNavigation.getState();
  store.setRouteStatus('loading');
  try {
    const routes = await routing.getRoutes({ origin, destination, mode, alternatives: true, signal: abort.signal });
    if (abort.signal.aborted) return;
    useNavigation.getState().setRoutes(routes);
  } catch (e) {
    if (abort.signal.aborted) return;
    const noRoute = e instanceof RoutingError && e.kind === 'no_route';
    useNavigation.getState().setRouteStatus('error', noRoute ? 'noRoute' : 'routeFailed');
  } finally {
    if (pending === abort) pending = null;
  }
}
