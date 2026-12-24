import { simulateTrip } from '@/navigation-engine';
import type { LocationData, NavigationRoute } from '@/types';

import type { LocationPermission, LocationProvider, LocationSubscription } from './LocationProvider';

/** Replays a route as if someone were travelling it. For trying navigation without moving. */
export class SimulatedLocationProvider implements LocationProvider {
  constructor(
    private route: NavigationRoute,
    private speedKmh: number,
    /** How many simulated seconds pass per real second. */
    private timeScale = 1,
  ) {}

  async checkPermission(): Promise<LocationPermission> {
    return 'granted';
  }

  async requestPermission(): Promise<LocationPermission> {
    return 'granted';
  }

  async getCurrent(): Promise<LocationData | null> {
    const { lat, lng } = this.route.geometry[0];
    return { lat, lng, timestamp: Date.now() };
  }

  async watch(onFix: (fix: LocationData) => void): Promise<LocationSubscription> {
    const trip = simulateTrip(this.route, { speedKmh: this.speedKmh, intervalMs: 1000, startTime: Date.now() });
    const tick = () => {
      const next = trip.next();
      if (next.done) {
        clearInterval(timer);
        return;
      }
      onFix(next.value);
    };
    const timer = setInterval(tick, 1000 / this.timeScale);
    tick();
    return { remove: () => clearInterval(timer) };
  }
}
