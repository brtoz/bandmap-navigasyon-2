import type {
  LocationData,
  Maneuver,
  NavigationRoute,
  NavigationState,
  RouteStep,
  SpeedLimitSpan,
} from '@/types';
import { distance } from '@/utils/geo';

import { DEFAULT_ENGINE_CONFIG, type EngineConfig } from './config';
import { snapToRoute, stepIndexAt } from './progress';

export type NavigationEvent =
  /** The traveller came within an alert distance of the next maneuver. `threshold` 0 = now. */
  | { type: 'alert'; threshold: number; maneuver: Maneuver; street: string; distance: number }
  | { type: 'step_changed'; stepIndex: number }
  | { type: 'off_route'; distanceFromRoute: number }
  | { type: 'back_on_route' }
  | { type: 'arrived' };

export interface EngineUpdate {
  state: NavigationState;
  events: NavigationEvent[];
}

const IDLE_STATE: NavigationState = {
  status: 'idle',
  position: null,
  bearing: 0,
  stepIndex: 0,
  nextManeuver: null,
  nextStreet: '',
  currentStreet: '',
  distanceToManeuver: 0,
  distanceRemaining: 0,
  durationRemaining: 0,
  eta: null,
  distanceFromRoute: 0,
  speed: { kmh: 0 },
};

/**
 * Turns a route and a stream of location fixes into navigation state and events.
 *
 * Pure logic: no timers, no I/O, no UI. Feed it fixes with `update`; it never fetches a new
 * route itself. When it reports `off_route`, the caller requests a route and calls `setRoute`.
 */
export class NavigationEngine {
  private route: NavigationRoute | null = null;
  private config: EngineConfig = DEFAULT_ENGINE_CONFIG.driving;
  private state: NavigationState = IDLE_STATE;
  private along = 0;
  private farFixes = 0;
  /** Step whose maneuver the alert bookkeeping below refers to. */
  private alertStep = -1;
  /** Smallest alert threshold already announced for that maneuver. */
  private alertedBelow = Infinity;
  private lastFix: LocationData | null = null;
  private smoothedKmh = 0;

  getState(): NavigationState {
    return this.state;
  }

  getRoute(): NavigationRoute | null {
    return this.route;
  }

  /** Starts (or restarts, after a reroute) navigation on a route. */
  setRoute(route: NavigationRoute, config?: Partial<EngineConfig>): void {
    this.route = route;
    this.config = { ...DEFAULT_ENGINE_CONFIG[route.mode], ...config };
    this.along = 0;
    this.farFixes = 0;
    this.alertStep = -1;
    this.alertedBelow = Infinity;
    this.state = this.buildState('navigating', route, 0, route.geometry[0], 0, 0, Date.now());
  }

  stop(): void {
    this.route = null;
    this.lastFix = null;
    this.smoothedKmh = 0;
    this.state = IDLE_STATE;
  }

  update(fix: LocationData): EngineUpdate {
    const route = this.route;
    if (!route || this.state.status === 'arrived') return { state: this.state, events: [] };

    const events: NavigationEvent[] = [];
    this.updateSpeed(fix);

    // While lost, search the whole route so the traveller can rejoin it anywhere.
    const lost = this.state.status === 'off_route';
    const progress = snapToRoute(
      route,
      fix,
      lost
        ? undefined
        : { near: this.along, back: this.config.backtrackWindow, ahead: this.config.lookaheadWindow },
    );

    // A poor fix gets the benefit of the doubt: its accuracy radius widens the corridor.
    const corridor = this.config.offRouteDistance + Math.min(fix.accuracy ?? 0, 50);
    if (progress.lateral > corridor) {
      this.farFixes += 1;
      if (!lost && this.farFixes >= this.config.offRouteFixes) {
        this.state = { ...this.state, status: 'off_route', position: toLatLng(fix), distanceFromRoute: progress.lateral, speed: { kmh: this.smoothedKmh }, heading: fix.heading };
        events.push({ type: 'off_route', distanceFromRoute: progress.lateral });
      } else {
        this.state = {
          ...this.state,
          position: lost ? toLatLng(fix) : this.state.position,
          distanceFromRoute: progress.lateral,
          // A slow fix has no direction; the last one stays rather than the old route's.
          ...(lost && fix.heading !== undefined ? { heading: fix.heading } : {}),
          // One stray fix does not mean another road: the limit stays until the route is lost.
          speed: lost ? { kmh: this.smoothedKmh } : { ...this.state.speed, kmh: this.smoothedKmh },
        };
      }
      return { state: this.state, events };
    }

    this.farFixes = 0;
    if (lost) events.push({ type: 'back_on_route' });
    this.along = progress.along;

    const previousStep = this.state.stepIndex;
    const stepIndex = stepIndexAt(route, this.along);
    if (stepIndex !== previousStep) events.push({ type: 'step_changed', stepIndex });

    const remaining = route.distance - this.along;
    const lastStep = stepIndex >= route.steps.length - 2;
    if (lastStep && remaining <= this.config.arrivalDistance) {
      this.state = this.buildState('arrived', route, stepIndex, progress.point, progress.bearing, progress.lateral, fix.timestamp);
      events.push({ type: 'arrived' });
      return { state: this.state, events };
    }

    this.state = this.buildState('navigating', route, stepIndex, progress.point, progress.bearing, progress.lateral, fix.timestamp);
    const alert = this.nextAlert(stepIndex);
    if (alert) events.push(alert);
    return { state: this.state, events };
  }

  /**
   * At most one alert per update: the tightest threshold the traveller is now inside, if it
   * has not been announced for this maneuver yet. Entering a short step therefore produces a
   * single alert, not one for every threshold that is already behind.
   */
  private nextAlert(stepIndex: number): NavigationEvent | null {
    const { nextManeuver, distanceToManeuver, nextStreet } = this.state;
    if (!nextManeuver) return null;
    if (this.alertStep !== stepIndex) {
      this.alertStep = stepIndex;
      this.alertedBelow = Infinity;
    }
    const thresholds = [...this.config.alertDistances, 0].sort((a, b) => a - b);
    for (const threshold of thresholds) {
      const reach = threshold === 0 ? this.config.atManeuverDistance : threshold;
      if (distanceToManeuver <= reach) {
        if (threshold >= this.alertedBelow) return null;
        this.alertedBelow = threshold;
        return { type: 'alert', threshold, maneuver: nextManeuver, street: nextStreet, distance: distanceToManeuver };
      }
    }
    return null;
  }

  private buildState(
    status: NavigationState['status'],
    route: NavigationRoute,
    stepIndex: number,
    position: NavigationState['position'],
    bearing: number,
    distanceFromRoute: number,
    now: number,
  ): NavigationState {
    const step: RouteStep | undefined = route.steps[stepIndex];
    const next: RouteStep | undefined = route.steps[stepIndex + 1];
    const distanceRemaining = Math.max(0, route.distance - this.along);
    const durationRemaining = remainingDuration(route, stepIndex, this.along);
    return {
      status,
      position,
      bearing,
      stepIndex,
      nextManeuver: next ? next.maneuver : null,
      nextStreet: next ? next.name : '',
      currentStreet: step ? step.name : '',
      distanceToManeuver: next ? Math.max(0, next.startDistance - this.along) : distanceRemaining,
      distanceRemaining,
      durationRemaining,
      eta: now + durationRemaining * 1000,
      distanceFromRoute,
      speed: this.speedAt(route, status),
    };
  }

  /** Current speed, with the posted limit where the map data has one, else the estimated one. */
  private speedAt(route: NavigationRoute, status: NavigationState['status']): NavigationState['speed'] {
    // Off the route the traveller is on some other road, whose limit is unknown.
    if (status !== 'navigating') return { kmh: this.smoothedKmh };
    const here = (s: SpeedLimitSpan) => this.along >= s.from && this.along < s.to;
    const posted = route.speedLimits?.find(here);
    if (posted) return posted.kmh > 0 ? { kmh: this.smoothedKmh, limitKmh: posted.kmh } : { kmh: this.smoothedKmh };
    const estimated = route.estimatedLimits?.find(here);
    return estimated ? { kmh: this.smoothedKmh, limitKmh: estimated.kmh, limitEstimated: true } : { kmh: this.smoothedKmh };
  }

  /**
   * Adds road details that arrived after navigation began, without restarting progress.
   * Ignored when the route has been replaced in the meantime.
   */
  addRouteDetails(routeId: string, details: Partial<Pick<NavigationRoute, 'crossings' | 'speedLimits' | 'estimatedLimits'>>): NavigationRoute | null {
    if (!this.route || this.route.id !== routeId) return null;
    this.route = { ...this.route, ...details };
    return this.route;
  }

  /** Uses the provider's speed when present, otherwise derives it from consecutive fixes. */
  private updateSpeed(fix: LocationData): void {
    let mps: number | null = null;
    if (typeof fix.speed === 'number' && fix.speed >= 0) {
      mps = fix.speed;
    } else if (this.lastFix && fix.timestamp > this.lastFix.timestamp) {
      const dt = (fix.timestamp - this.lastFix.timestamp) / 1000;
      if (dt <= 10) mps = distance(this.lastFix, fix) / dt;
    }
    this.lastFix = fix;
    if (mps === null) return;
    const kmh = mps * 3.6;
    this.smoothedKmh = this.smoothedKmh === 0 ? kmh : this.smoothedKmh * 0.6 + kmh * 0.4;
    if (this.smoothedKmh < 0.5) this.smoothedKmh = 0;
  }
}

function toLatLng(fix: LocationData) {
  return { lat: fix.lat, lng: fix.lng };
}

/** Router's time for the rest of the current step, pro rata, plus all later steps. */
function remainingDuration(route: NavigationRoute, stepIndex: number, along: number): number {
  const step = route.steps[stepIndex];
  if (!step) return 0;
  const done = step.distance > 0 ? Math.min(1, Math.max(0, (along - step.startDistance) / step.distance)) : 1;
  let total = step.duration * (1 - done);
  for (let i = stepIndex + 1; i < route.steps.length; i++) total += route.steps[i].duration;
  return total;
}
