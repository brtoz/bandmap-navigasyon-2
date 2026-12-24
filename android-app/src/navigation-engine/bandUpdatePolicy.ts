import type { BandDisplaySettings, LatLng, ManeuverType, NavigationRoute, NavigationState } from '@/types';

import { BAND_MAP, bandScale, buildBandMap, type BandMap } from './bandMap';

import { headingAlong } from './camera';
import type { NavigationEvent } from './NavigationEngine';

/**
 * Phone -> band message. Same short keys as the Phase 0 proof of concept (poc/band), so the
 * band app there can already display it.
 */
export interface BandNavMessage {
  t: 'nav';
  seq: number;
  /** Maneuver id. */
  m: ManeuverType;
  /** Distance to the maneuver in metres, already rounded for display. */
  d: number;
  /** Street the maneuver leads onto. */
  s?: string;
  /** Speed in km/h. */
  v?: number;
  /** Posted speed limit in km/h. */
  lim?: number;
  /**
   * Estimated speed limit in km/h, instead of `lim`; the band draws a grey ring. A field of its
   * own, so that an older band app shows nothing rather than a red sign.
   */
  el?: number;
  /** Arrival time, "HH:MM". */
  eta?: string;
  /** Distance left to the destination, in metres. */
  rem?: number;
  /** Time left to the destination, in minutes. */
  dur?: number;
  /** Share of the trip completed, 0..100. */
  p?: number;
  /** 1 short vibration, 2 long. */
  vib?: 1 | 2;
  /** Present in map mode: what the band draws in its map card. */
  map?: BandMap;
  /** 1 while the traveller is off the route; the band shows its card in amber. */
  o?: 1;
  /** Language for the few words the band shows by itself. */
  l?: 'tr' | 'en';
}

/** Tells the band the trip is over, so it returns to its idle screen. */
export interface BandStopMessage {
  t: 'stop';
}

/**
 * Rounds a distance the way it is shown, so that a new message is only needed when the number
 * on the band would actually change: 5 m steps near the turn, 100 m steps far from it.
 */
export function displayDistance(metres: number): number {
  if (metres < 50) return Math.round(metres / 5) * 5;
  if (metres < 300) return Math.round(metres / 10) * 10;
  if (metres < 1000) return Math.round(metres / 50) * 50;
  return Math.round(metres / 100) * 100;
}

function formatClock(time: number): string {
  const d = new Date(time);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export interface BandUpdateOptions {
  /** Whether alerts, off-route and arrival should vibrate. */
  vibrateOnAlerts: boolean;
  vibrateOnOffRoute: boolean;
  vibrateOnArrival: boolean;
  /** A message is repeated after this long without one, so the band can tell the link is alive. */
  heartbeatMs: number;
  /** Language of the phone's interface, passed on to the band. */
  language?: 'tr' | 'en';
  /** Building outlines near a point, for the map. Must answer at once from what is loaded. */
  buildingsNear?: (center: LatLng, radius: number) => { ring: LatLng[] }[];
}

/** Fixes come about once a second, some a little early: those must not wait for the next one. */
const EARLY = 0.7;
/** Without a new fix for this long, nobody knows how the traveller moves: the map stands still. */
const REPEAT_S = 2.5;
/** About how long a message takes to appear on the band. An assumption: the band cannot report it. */
const TRANSIT_S = 0.4;

/**
 * Decides when the band needs a new message. Sends when what the band shows would change
 * (maneuver, rounded distance, street) or when an event should vibrate, never faster than the
 * configured minimum interval unless a vibration is due, and at a slow heartbeat otherwise.
 */
export class BandUpdatePolicy {
  private seq = 0;
  private lastKey = '';
  private lastSentAt = -Infinity;
  private scale: number | undefined;
  private last: { routeId: string; along: number; at: number; state: NavigationState; pace: number } | null = null;

  constructor(private options: BandUpdateOptions) {}

  reset(): void {
    this.lastKey = '';
    this.lastSentAt = -Infinity;
    this.last = null;
  }

  /** Metres a second along the route, from the last two fixes; the smoothed speed lags behind. */
  private pace(route: NavigationRoute, along: number, state: NavigationState, now: number): number {
    const last = this.last;
    // The same state again is a repeat without a new fix, not a traveller who has stopped.
    if (last && last.state === state) return (now - last.at) / 1000 > REPEAT_S ? 0 : last.pace;
    const seconds = last && last.routeId === route.id ? (now - last.at) / 1000 : 0;
    let pace = 0;
    if (state.status === 'navigating') {
      if (!last || seconds < 0.1 || seconds > 5) pace = state.speed.kmh / 3.6;
      else pace = Math.max(0, Math.min(60, (along - last.along) / seconds));
    }
    this.last = { routeId: route.id, along, at: now, state, pace };
    return pace;
  }

  next(
    state: NavigationState,
    events: NavigationEvent[],
    display: BandDisplaySettings,
    now: number,
    /** The route being travelled, for the progress bar and the map. */
    route?: NavigationRoute | null,
  ): BandNavMessage | null {
    if (state.status === 'idle') return null;

    let vib: 0 | 1 | 2 = 0;
    for (const e of events) {
      if (e.type === 'alert' && this.options.vibrateOnAlerts) vib = Math.max(vib, e.threshold === 0 ? 2 : 1) as 0 | 1 | 2;
      if (e.type === 'off_route' && this.options.vibrateOnOffRoute) vib = 2;
      if (e.type === 'arrived' && this.options.vibrateOnArrival) vib = 2;
    }

    const arrived = state.status === 'arrived';
    const maneuver: ManeuverType = arrived ? 'arrive' : (state.nextManeuver?.type ?? 'straight');
    const d = arrived ? 0 : displayDistance(state.distanceToManeuver);
    const street = display.showStreet ? state.nextStreet || state.currentStreet : '';
    const routeDistance = route?.distance;
    // While off route the map stays on, drawn from the last position on the route: an out-of-date
    // picture with an "off route" card is more use on the wrist than a blank one.
    const mapMode = display.mode === 'map' && !!route && !arrived;
    const along = route ? route.distance - state.distanceRemaining : 0;
    const pace = route ? this.pace(route, along, state, now) : 0;
    if (route) this.scale = bandScale(route.mode, state.speed.kmh, state.distanceToManeuver, this.scale);
    // In map mode the picture changes as the traveller moves: a new message every 3 band pixels.
    const mapStep = mapMode && route ? `${this.scale}/${Math.floor(along / ((this.scale ?? 1) * 3))}` : '';
    const limit = display.showSpeedLimit ? `${state.speed.limitKmh ?? ''}${state.speed.limitEstimated ? '~' : ''}` : '';
    // In steps of 3 km/h, with standing still as a step of its own.
    const speed = display.showSpeed ? Math.ceil(Math.round(state.speed.kmh) / 3) : '';
    const key = `${speed}|${state.status}|${maneuver}|${d}|${street}|${mapStep}|${limit}`;

    const changed = key !== this.lastKey;
    const sinceLast = now - this.lastSentAt;
    const due = vib !== 0 || (changed && sinceLast >= display.minUpdateIntervalMs * EARLY) || sinceLast >= this.options.heartbeatMs;
    if (!due) return null;

    this.lastKey = key;
    this.lastSentAt = now;
    const message: BandNavMessage = { t: 'nav', seq: this.seq++, m: maneuver, d };
    if (this.options.language) message.l = this.options.language;
    if (state.status === 'off_route') message.o = 1;
    if (street) message.s = street;
    if (display.showSpeed) message.v = Math.round(state.speed.kmh);
    if (display.showSpeedLimit && state.speed.limitKmh !== undefined) {
      if (state.speed.limitEstimated) message.el = state.speed.limitKmh;
      else message.lim = state.speed.limitKmh;
    }
    if (display.showEta && state.eta !== null) message.eta = formatClock(state.eta);
    if (!arrived) {
      message.rem = displayDistance(state.distanceRemaining);
      message.dur = Math.max(1, Math.round(state.durationRemaining / 60));
    }
    if (routeDistance && routeDistance > 0) {
      message.p = arrived ? 100 : Math.round(Math.max(0, Math.min(1, 1 - state.distanceRemaining / routeDistance)) * 100);
    }
    if (vib !== 0) message.vib = vib;
    if (mapMode && route) {
      const next = route.steps[state.stepIndex + 1];
      // Everything the map can show lies within its diagonal of the traveller.
      const reach = Math.hypot(BAND_MAP.width, BAND_MAP.height) * (this.scale ?? 1);
      const around = state.position && this.options.buildingsNear ? this.options.buildingsNear(state.position, reach) : undefined;
      // Drawn for where the traveller will be when it appears, and gliding on from there, but
      // never past the next turn: the glide is straight and the road is not.
      const room = Math.max(0, state.distanceToManeuver);
      const lead = Math.min(pace * TRANSIT_S, room, state.distanceRemaining);
      const bearing = state.status === 'navigating' ? headingAlong(route, along + lead) : state.bearing;
      message.map = buildBandMap(route, along + lead, bearing, next?.startDistance, around, this.scale);
      const glide = Math.round(Math.min(pace, room - lead) / (this.scale ?? 1));
      if (glide > 0) message.map.g = glide;
    }
    return message;
  }
}
