import type { LocationData } from '@/types';

export type LocationPermission = 'granted' | 'denied' | 'blocked';

export interface LocationSubscription {
  remove(): void;
}

/** A source of position fixes: the phone's GPS, or a simulated trip. */
export interface LocationProvider {
  /** Asks the user when needed. 'blocked' means the system will not ask again. */
  requestPermission(): Promise<LocationPermission>;
  /** One fix, or null when none can be obtained. */
  getCurrent(): Promise<LocationData | null>;
  watch(onFix: (fix: LocationData) => void, onError: (message: string) => void): Promise<LocationSubscription>;
}
