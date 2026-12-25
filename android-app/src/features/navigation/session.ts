import { SIMULATION_SPEED } from '@/config';
import { language } from '@/i18n';
import { BandUpdatePolicy, COARSE_ACCURACY_M, NavigationEngine, type NavigationEvent } from '@/navigation-engine';
import { band, buildings, deviceLocation, routing, speedLimitEstimates, tripKeeper } from '@/services';
import type { LocationProvider, LocationSubscription } from '@/services/location/LocationProvider';
import { SimulatedLocationProvider } from '@/services/location/simulatedLocation';
import { useNavigation } from '@/store/navigationStore';
import { useSettings } from '@/store/settingsStore';
import type { LocationData, NavigationRoute } from '@/types';

import { tripNotice } from './tripNotice';

const REROUTE_RETRY_MS = 8000;
const BAND_HEARTBEAT_MS = 10_000;
const BAND_RECONNECT_MS = 15_000;
/** A send that has not finished after this long no longer holds back the next one. */
const BAND_SEND_TIMEOUT_MS = 3000;
/** Without a fix for this long, a timer keeps the band informed instead. */
const BAND_TICK_MS = 3000;
/** How long the trip still runs in the background after arrival, so that the band surely hears of it. */
const KEEP_AFTER_ARRIVAL_MS = 60_000;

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
  /** Counts starts and stops, so that what belongs to an earlier trip can be told apart. */
  private tripId = 0;
  /** The route's details were given up for a reroute and have to be fetched again to keep it. */
  private detailsMissing = false;
  private bandTimer: ReturnType<typeof setInterval> | null = null;
  private arrivalTimer: ReturnType<typeof setTimeout> | null = null;
  private lastFixAt = 0;
  private lastBandAttemptAt = 0;
  private bandBusySince: number | null = null;
  private heldEvents: NavigationEvent[] = [];

  /** Rejects when the location watch is refused; nothing of the trip is left running then. */
  async start(route: NavigationRoute, simulate: boolean): Promise<void> {
    this.stop();
    const trip = ++this.tripId;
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
    // Right away: Android allows it only while the app is on screen.
    tripKeeper.start(tripNotice(this.engine.getState()), () => this.stop());

    const provider: LocationProvider = simulate
      ? new SimulatedLocationProvider(route, SIMULATION_SPEED[route.mode], 4)
      : deviceLocation;
    let subscription: LocationSubscription;
    try {
      subscription = await provider.watch(
        (fix) => {
          if (trip === this.tripId) this.onFix(fix);
        },
        () => {
          // A provider error is not fatal: the last state stays on screen until fixes resume.
        },
      );
    } catch (e) {
      if (trip === this.tripId) this.stop();
      throw e;
    }
    // A second start or a stop came in between: this watch belongs to nobody.
    if (trip !== this.tripId) return subscription.remove();
    // On a very short trip the first fix may already have been the arrival.
    if (this.engine.getState().status === 'arrived') subscription.remove();
    else this.subscription = subscription;
    // The band takes silence for a lost link, and what failed to arrive has to be sent again, also
    // when no fix comes: in a tunnel or after arrival. Between fixes the timer stays out of the way.
    this.lastFixAt = Date.now();
    this.bandTimer = setInterval(() => {
      if (Date.now() - this.lastFixAt >= BAND_TICK_MS) this.notifyBand([]);
    }, BAND_TICK_MS);
  }

  stop(): void {
    this.running = false;
    this.tripId += 1;
    if (this.bandTimer !== null) clearInterval(this.bandTimer);
    this.bandTimer = null;
    if (this.arrivalTimer !== null) clearTimeout(this.arrivalTimer);
    this.arrivalTimer = null;
    tripKeeper.stop();
    this.subscription?.remove();
    this.subscription = null;
    this.rerouteAbort?.abort();
    this.rerouteAbort = null;
    this.detailsAbort?.abort();
    this.detailsAbort = null;
    this.detailsMissing = false;
    if (this.policy && band.getConnection().status === 'connected') void band.sendNavigation({ t: 'stop' });
    this.engine.stop();
    this.policy = null;
    const store = useNavigation.getState();
    store.setActiveRoute(null);
    store.setNav(null);
    store.setRerouting(false);
    store.setRerouteFailed(false);
  }

  private onFix(fix: LocationData): void {
    if (!this.running) return;
    this.lastFixAt = Date.now();
    const { state, events } = this.engine.update(fix);
    const store = useNavigation.getState();
    store.setLocation(fix);
    store.setNav(state);
    tripKeeper.update(tripNotice(state));
    this.notifyBand(events);
    // A position good only to a few hundred metres would give a route from the wrong road.
    const coarse = (fix.accuracy ?? 0) > COARSE_ACCURACY_M;
    if (state.status === 'off_route' && !coarse && useSettings.getState().navigation.autoReroute) {
      void this.reroute(fix);
    }
    if (state.status !== 'off_route') this.cancelReroute();
    if (state.status === 'arrived') {
      this.subscription?.remove();
      this.subscription = null;
      this.arrivalTimer ??= setTimeout(() => tripKeeper.stop(), KEEP_AFTER_ARRIVAL_MS);
    }
  }

  /** The band is optional: a failed or impossible send never affects navigation on the phone. */
  private notifyBand(events: NavigationEvent[]): void {
    if (!this.policy) return;
    const status = band.getConnection().status;
    if (status !== 'connected') {
      this.heldEvents = this.stillTrue([...this.heldEvents, ...events]);
      this.policy.reset();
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
    const sent = this.heldEvents;
    this.heldEvents = [];
    if (!message) return;
    this.bandBusySince = now;
    const trip = this.tripId;
    void band.sendNavigation(message).then((ok) => {
      if (trip !== this.tripId) return;
      const current = this.bandBusySince === now;
      if (current) this.bandBusySince = null;
      if (!ok) {
        // The next fix or the timer sends it again. Not at once, which would only fail again.
        this.heldEvents = this.stillTrue([...sent, ...this.heldEvents]);
        this.policy?.reset();
      } else if (current && this.heldEvents.length > 0) {
        this.notifyBand([]);
      }
    });
  }

  /**
   * The events still worth a vibration when a message goes out late: a missed turn alert is about
   * a place already passed, but the traveller is still off the route or still at the destination.
   */
  private stillTrue(events: NavigationEvent[]): NavigationEvent[] {
    const { status } = this.engine.getState();
    return events.filter((e) => (e.type === 'off_route' || e.type === 'arrived') && e.type === status);
  }

  /** While a trip runs, a lost link is retried every 15 s when the user allows it. */
  private reconnectBand(status: string): void {
    if (status === 'unsupported' || status === 'connecting') return;
    if (!useSettings.getState().bandDisplay.autoReconnect) return;
    const now = Date.now();
    if (now - this.lastBandAttemptAt < BAND_RECONNECT_MS) return;
    this.lastBandAttemptAt = now;
    void band.connect();
  }

  /**
   * Fetches speed limits (posted and estimated) and side roads for the route being driven, in the background. The
   * trip never waits for them and works without them.
   */
  private loadDetails(route: NavigationRoute): void {
    this.detailsAbort?.abort();
    this.detailsMissing = false;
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

  /**
   * Back on the route or arrived: a route still being fetched is no longer wanted. Applied late, it
   * would undo the arrival or replace a good route with one from a place long left.
   */
  private cancelReroute(): void {
    const store = useNavigation.getState();
    if (this.rerouteAbort) {
      this.rerouteAbort.abort();
      this.rerouteAbort = null;
      store.setRerouting(false);
    }
    if (store.rerouteFailed) store.setRerouteFailed(false);
    const { status } = this.engine.getState();
    const route = this.engine.getRoute();
    if (this.detailsMissing && route && status === 'navigating') this.loadDetails(route);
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
    if (this.detailsAbort) this.detailsMissing = true;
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
      if (abort.signal.aborted) return;
      if (!route) throw new Error('No route');
      const settings = useSettings.getState().navigation;
      this.engine.setRoute(route, { alertDistances: settings.alertDistances[route.mode] }, fix.timestamp);
      this.policy?.reset();
      store.setRerouteFailed(false);
      store.setActiveRoute(route);
      store.setNav(this.engine.getState());
      this.loadDetails(route);
    } catch {
      // Stay on the old route; the next off-route fix after the retry delay tries again.
      if (!abort.signal.aborted) store.setRerouteFailed(true);
    } finally {
      // After an abort the flag belongs to whatever came next, perhaps another trip.
      if (this.rerouteAbort === abort) {
        this.rerouteAbort = null;
        store.setRerouting(false);
      }
    }
  }
}

export const navigationSession = new NavigationSession();
