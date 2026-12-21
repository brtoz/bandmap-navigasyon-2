import type { LocationData, NavigationRoute } from '@/types';
import { bearing, pointAlong } from '@/utils/geo';

export interface SimulationOptions {
  speedKmh: number;
  /** Time between fixes in milliseconds. */
  intervalMs: number;
  startTime?: number;
  /** Distance along the route to start from, in metres. */
  startAlong?: number;
}

/**
 * Location fixes for a traveller following a route at a constant speed. Used by the engine's
 * tests and by the app's "simulate trip" option, so navigation can be tried without moving.
 */
export function* simulateTrip(route: NavigationRoute, options: SimulationOptions): Generator<LocationData> {
  const mps = options.speedKmh / 3.6;
  const stepMetres = mps * (options.intervalMs / 1000);
  let time = options.startTime ?? 0;
  let along = options.startAlong ?? 0;
  for (;;) {
    const clamped = Math.min(along, route.distance);
    const { point, segment } = pointAlong(route.geometry, route.cumulative, clamped);
    const next = route.geometry[Math.min(segment + 1, route.geometry.length - 1)];
    yield {
      lat: point.lat,
      lng: point.lng,
      accuracy: 5,
      heading: bearing(route.geometry[segment], next),
      speed: mps,
      timestamp: time,
    };
    if (along >= route.distance) return;
    along += stepMetres;
    time += options.intervalMs;
  }
}
