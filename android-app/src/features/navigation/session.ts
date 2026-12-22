import { SIMULATION_SPEED } from '@/config';
import { language } from '@/i18n';
import { BandUpdatePolicy, NavigationEngine, type NavigationEvent } from '@/navigation-engine';
import { band, buildings, deviceLocation, routing, speedLimitEstimates } from '@/services';
import type { LocationProvider, LocationSubscription } from '@/services/location/LocationProvider';
import { SimulatedLocationProvider } from '@/services/location/simulatedLocation';
import { useNavigation } from '@/store/navigationStore';
import { useSettings } from '@/store/settingsStore';
import type { LocationData, NavigationRoute } from '@/types';

const REROUTE_RETRY_MS = 8000;
const BAND_HEARTBEAT_MS = 10_000;
const BAND_RECONNECT_MS = 15_000;
/** A send that has not finished after this long no longer holds back the next one. */
const BAND_SEND_TIMEOUT_MS = 3000;

/**
 * Runs one trip: feeds location fixes to the engine, publishes the state to the store, asks
 * for a new route when the traveller leaves the route, and hands instructions to the band link.
 * One session at a time; `start` replaces a running one.
 */
class NavigationSession {
  private engine = new NavigationEngine();
  private policy: BandUpdatePolicy | null = null;
  private subscription: LocationSubscription | null = null;
  private rerouteAbort: AbortController | null = null;
  private detailsAbort: AbortController | null = null;
  private lastRerouteAt = 0;
  private running = false;
  private lastBandAttemptAt = 0;
  private bandBusySince: number | null = null;
  private heldEvents: NavigationEvent[] = [];

  async start(route: NavigationRoute, simulate: boolean): Promise<void> {
    this.stop();
    const settings = useSettings.getState().navigation;
    this.running = true;
    this.bandBusySince = null;
    this.heldEvents = [];
    this.engine.setRoute(route, { alertDistances: settings.alertDistances[route.mode] });
    this.policy = new BandUpdatePolicy({
      vibrateOnAlerts: settings.vibrateOnAlerts,
      vibrateOnOffRoute: settings.vibrateOnOffRoute,
      vibrateOnArrival: settings.vibrateOnArrival,
      heartbeatMs: BAND_HEARTBEAT_MS,
      language,
      buildingsNear: (center, radius) => buildings.near(center, radius),
    });
    const store = useNavigation.getState();
    store.setActiveRoute(route);
    store.setNav(this.engine.getState());
    store.setRerouting(false);
    this.loadDetails(route);

    const provider: LocationProvider = simulate
      ? new SimulatedLocationProvider(route, SIMULATION_SPEED[route.mode], 4)
      : deviceLocation;
    const subscription = await provider.watch(
      (fix) => this.onFix(fix),
      () => {
        // A provider error is not fatal: the last state stays on screen until fixes resume.
      },
    );
    if (this.running) this.subscription = subscription;
    else subscription.remove();
  }

  stop(): void {
    this.running = false;
    this.subscription?.remove();
    this.subscription = null;
    this.rerouteAbort?.abort();
    this.rerouteAbort = null;
    this.detailsAbort?.abort();
    this.detailsAbort = null;
    if (this.policy && band.getConnection().status === 'connected') void band.sendNavigation({ t: 'stop' });
    this.engine.stop();
    this.policy = null;
    const store = useNavigation.getState();
    store.setActiveRoute(null);
    store.setNav(null);
    store.setRerouting(false);
  }

  private onFix(fix: LocationData): void {
    if (!this.running) return;
    const { state, events } = this.engine.update(fix);
    const store = useNavigation.getState();
    store.setLocation(fix);
    store.setNav(state);
    this.notifyBand(events);
    if (state.status === 'off_route' && useSettings.getState().navigation.autoReroute) {
      void this.reroute(fix);
    }
    if (state.status === 'arrived') {
      this.subscription?.remove();
      this.subscription = null;
    }
  }

  /** The band is optional: a failed or impossible send never affects navigation on the phone. */
  private notifyBand(events: NavigationEvent[]): void {
    if (!this.policy) return;
    const status = band.getConnection().status;
    if (status !== 'connected') {
      this.heldEvents = [];
      this.reconnectBand(status);
      return;
    }
    // One message at a time: on a slow link a queue would show the traveller ever further back.
    // What should vibrate is kept for the next message.
    const now = Date.now();
    this.heldEvents.push(...events);
    if (this.bandBusySince !== null && now - this.bandBusySince < BAND_SEND_TIMEOUT_MS) return;
    const message = this.policy.next(
      this.engine.getState(),
      this.heldEvents,
      useSettings.getState().bandDisplay,
      now,
      this.engine.getRoute(),
    );
    this.heldEvents = [];
    if (!message) return;
    this.bandBusySince = now;
    void band.sendNavigation(message).finally(() => {
      if (this.bandBusySince !== now) return;
      this.bandBusySince = null;
      // After arrival no further fix comes that would carry what was held back.
      if (this.running && this.heldEvents.length > 0) this.notifyBand([]);
    });
  }

  /** While a trip runs, a lost link is retried every 15 s when the user allows it. */
  private reconnectBand(status: string): void {
    if (status === 'unsupported' || status === 'connecting') return;
    if (!useSettings.getState().bandDisplay.autoReconnect) return;
    const now = Date.now();
    if (now - this.lastBandAttemptAt < BAND_RECONNECT_MS) return;
    this.lastBandAttemptAt = now;
    this.policy?.reset();
    void band.connect();
  }

  /**
   * Fetches speed limits (posted and estimated) and side roads for the route being driven, in the background. The
   * trip never waits for them and works without them.
   */
  private loadDetails(route: NavigationRoute): void {
    this.detailsAbort?.abort();
    this.detailsAbort = null;
    const abort = new AbortController();
    this.detailsAbort = abort;
    const add = (details: Parameters<NavigationEngine['addRouteDetails']>[1]) => {
      if (!this.running || abort.signal.aborted) return;
      const updated = this.engine.addRouteDetails(route.id, details);
      if (updated) useNavigation.getState().setActiveRoute(updated);
    };
    // Two services, asked side by side: each adds what it knows when it answers. Optional data:
    // without it there is no limit sign and there are no side-road stubs.
    void Promise.allSettled([
      routing.getRouteDetails?.(route, abort.signal).then((details) => {
        if (details) add(details);
      }),
      speedLimitEstimates?.estimate(route, (estimatedLimits) => add({ estimatedLimits }), abort.signal),
    ]).finally(() => {
      if (this.detailsAbort === abort) this.detailsAbort = null;
    });
  }

  private async reroute(fix: LocationData): Promise<void> {
    const current = this.engine.getRoute();
    const now = Date.now();
    if (!current || this.rerouteAbort || now - this.lastRerouteAt < REROUTE_RETRY_MS) return;
    this.lastRerouteAt = now;
    const abort = new AbortController();
    this.rerouteAbort = abort;
    const store = useNavigation.getState();
    store.setRerouting(true);
    // Details of the route being left are worthless now and would hold up the queue.
    const detailsCancelled = this.detailsAbort !== null;
    this.detailsAbort?.abort();
    this.detailsAbort = null;
    try {
      const [route] = await routing.getRoutes({
        origin: fix,
        destination: current.destination,
        mode: current.mode,
        heading: fix.heading,
        signal: abort.signal,
      });
      if (!this.running || abort.signal.aborted) return;
      const settings = useSettings.getState().navigation;
      this.engine.setRoute(route, { alertDistances: settings.alertDistances[route.mode] });
      this.policy?.reset();
      store.setActiveRoute(route);
      store.setNav(this.engine.getState());
      this.loadDetails(route);
    } catch {
      // Stay on the old route; the next off-route fix after the retry delay tries again.
      if (this.running && !abort.signal.aborted && detailsCancelled) this.loadDetails(current);
    } finally {
      if (this.rerouteAbort === abort) this.rerouteAbort = null;
      if (this.running) useNavigation.getState().setRerouting(false);
    }
  }
}

export const navigationSession = new NavigationSession();
