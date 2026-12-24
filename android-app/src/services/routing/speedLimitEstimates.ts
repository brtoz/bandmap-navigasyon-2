import type { LatLng, NavigationRoute, SpeedLimitSpan } from '@/types';

import { distance, pointAlong, projectOnSegment } from '@/utils/geo';

import { abortError, isAbort, Throttle } from '../throttle';
import { withTimeout } from '../timeout';
import { RoutingError } from './RoutingProvider';

/** Speed limits for a whole route from a source that also fills in roads without a posted one. */
export interface SpeedLimitEstimator {
  /**
   * Calls `onSpans` with everything known so far each time another part of the route has been
   * looked up, in route order. A part that fails is retried or left out; rejects only when the
   * service refuses the app altogether.
   */
  estimate(route: NavigationRoute, onSpans: (spans: SpeedLimitSpan[]) => void, signal?: AbortSignal): Promise<void>;
}

interface MatchedStep {
  from_index: number;
  to_index: number;
  speed_limit?: number;
}

export interface GeoapifyMatchResponse {
  features?: {
    properties?: { legs?: { steps?: MatchedStep[] }[] };
    /** One line per leg; the steps' indices refer to their leg's line. */
    geometry?: { coordinates?: number[][][] };
  }[];
}

/** A matched road farther than this from the route is some other road. */
const MAX_LATERAL_M = 25;

/** Places the matched steps' limits on the route. `from` is where the matched part begins. */
export function convertGeoapifyMatch(answer: GeoapifyMatchResponse, route: NavigationRoute, from = 0): SpeedLimitSpan[] {
  const feature = answer.features?.[0];
  const spans: SpeedLimitSpan[] = [];
  const { geometry, cumulative } = route;
  let along = from;
  let segment = 0;
  // Each matched point is looked for only as far ahead as it lies from the last one found, so a
  // route that passes the same road twice is not cut short.
  const found: LatLng = pointAlong(geometry, cumulative, from).point;
  let previous = found;
  let walked = 0;
  let misses = 0;
  const locate = (point: number[] | undefined): number | null => {
    if (!point) return null;
    const at = { lng: point[0], lat: point[1] };
    walked += distance(previous, at);
    previous = at;
    // After a stretch that did not match, the route may be longer than the matched road was.
    const reach = along + walked * 1.2 + 30 + misses * 100;
    // Everything before `segment` is behind for good, so a long route is walked only once.
    while (segment < geometry.length - 2 && cumulative[segment + 1] < along - 5) segment++;
    const latMargin = (MAX_LATERAL_M * 1.1) / 111_195;
    const lngMargin = latMargin / Math.max(0.01, Math.cos((at.lat * Math.PI) / 180));
    let best = Infinity;
    let position = along;
    for (let i = segment; i < geometry.length - 1 && cumulative[i] <= reach; i++) {
      const a = geometry[i];
      const b = geometry[i + 1];
      // Plain comparisons first: after a miss the window is wide, and most of it is nowhere near.
      const near =
        Math.min(a.lat, b.lat) - at.lat < latMargin && at.lat - Math.max(a.lat, b.lat) < latMargin &&
        Math.min(a.lng, b.lng) - at.lng < lngMargin && at.lng - Math.max(a.lng, b.lng) < lngMargin;
      const p = near ? projectOnSegment(at, a, b) : null;
      // The first place that fits; a later pass over the same road is another matter.
      if (best <= MAX_LATERAL_M && (!p || p.distance > MAX_LATERAL_M)) break;
      if (!p) continue;
      if (p.distance >= best) continue;
      best = p.distance;
      position = cumulative[i] + (cumulative[i + 1] - cumulative[i]) * p.t;
    }
    if (best > MAX_LATERAL_M) {
      misses++;
      return null;
    }
    walked = 0;
    misses = 0;
    along = Math.max(along, position);
    return along;
  };
  (feature?.properties?.legs ?? []).forEach((leg, i) => {
    const line = feature?.geometry?.coordinates?.[i] ?? [];
    for (const step of leg.steps ?? []) {
      const start = locate(line[step.from_index]);
      let end = start;
      for (let k = step.from_index + 1; k <= step.to_index; k++) end = locate(line[k]) ?? end;
      const kmh = Math.round(step.speed_limit ?? 0);
      if (start === null || end === null || end <= start || kmh <= 0) continue;
      const last = spans[spans.length - 1];
      if (last && last.kmh === kmh && start - last.to < 1) last.to = end;
      else spans.push({ from: start, to: end, kmh });
    }
  });
  return spans;
}

export interface GeoapifyLimitsOptions {
  baseUrl: string;
  /** Not needed when `baseUrl` is the proxy, which adds it. */
  apiKey?: string;
  userAgent?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  throttle?: Throttle;
  sleep?: (ms: number) => Promise<void>;
}

/** The service takes at most 1000 points a request and charges one credit per 100 points. */
const POINTS_PER_REQUEST = 1000;
/** At most 100 credits a route, so one very long trip cannot use up the day's 3000. */
const MAX_REQUESTS = 10;
/** Waits before asking again after a lost connection or too many requests a minute. */
const RETRY_MS = [3000, 10_000, 30_000, 60_000];
/** Key refused: asking again would not help. */
const REFUSED = new Set([401, 403]);
/** Usually a limit that is over within a minute, but also a day's allowance that is used up. */
const TOO_MANY = 429;

class RefusedError extends RoutingError {}
class TooManyError extends RoutingError {}

/**
 * Geoapify Map Matching: the roads under the route's own shape with their speed limit. The
 * answer does not say which limits are posted and which are the default for that kind of road,
 * so the app treats all of them as estimates and prefers a posted limit where it has one.
 */
export class GeoapifySpeedLimits implements SpeedLimitEstimator {
  private throttle: Throttle;

  constructor(private options: GeoapifyLimitsOptions) {
    this.throttle = options.throttle ?? new Throttle(250);
  }

  async estimate(route: NavigationRoute, onSpans: (spans: SpeedLimitSpan[]) => void, signal?: AbortSignal): Promise<void> {
    // Limits are for motor traffic.
    if (route.mode !== 'driving') return;
    let spans: SpeedLimitSpan[] = [];
    const last = route.geometry.length - 1;
    for (let request = 0, start = 0; request < MAX_REQUESTS && start < last; request++) {
      const end = Math.min(last, start + POINTS_PER_REQUEST - 1);
      const waypoints = route.geometry
        .slice(start, end + 1)
        .map((p) => ({ location: [Number(p.lng.toFixed(6)), Number(p.lat.toFixed(6))] }));
      const answer = await this.ask({ mode: 'drive', waypoints }, signal);
      if (answer) {
        spans = [...spans, ...convertGeoapifyMatch(answer, route, route.cumulative[start])];
        onSpans(spans);
      }
      start = end;
    }
  }

  /** One part of the route: null when the service cannot answer for it. */
  private async ask(body: unknown, signal?: AbortSignal): Promise<GeoapifyMatchResponse | null> {
    const sleep = this.options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.post(body, signal);
      } catch (e) {
        if (isAbort(e) || e instanceof RefusedError) throw e;
        const tooMany = e instanceof TooManyError;
        if (!tooMany && !(e instanceof RoutingError && e.kind === 'network')) return null;
        if (attempt >= RETRY_MS.length) {
          // Still refused after the minute is over: the other parts would fare no better.
          if (tooMany) throw new RefusedError(e.message, 'bad_response');
          return null;
        }
        await sleep(RETRY_MS[attempt]);
        if (signal?.aborted) throw abortError();
      }
    }
  }

  private post(body: unknown, signal?: AbortSignal): Promise<GeoapifyMatchResponse> {
    const { baseUrl, apiKey, userAgent, timeoutMs, fetchImpl } = this.options;
    return this.throttle.run(async () => {
      try {
        return await withTimeout(timeoutMs ?? 25_000, signal, async (requestSignal) => {
          const response = await (fetchImpl ?? fetch)(`${baseUrl}/v1/mapmatching${apiKey ? `?apiKey=${encodeURIComponent(apiKey)}` : ''}`, {
            method: 'POST',
            signal: requestSignal,
            headers: { 'Content-Type': 'application/json', ...(userAgent ? { 'User-Agent': userAgent } : {}) },
            body: JSON.stringify(body),
          });
          if (REFUSED.has(response.status)) throw new RefusedError(`The speed limit service refused the request (${response.status})`, 'bad_response');
          if (response.status === TOO_MANY) throw new TooManyError('The speed limit service is asked too often (429)', 'bad_response');
          if (!response.ok) throw new RoutingError(`The speed limit service answered with status ${response.status}`, 'bad_response');
          return (await response.json()) as GeoapifyMatchResponse;
        });
      } catch (e) {
        if (isAbort(e) || e instanceof RoutingError) throw e;
        throw new RoutingError('Could not reach the speed limit service', 'network');
      }
    }, signal);
  }
}
