import type { LocationData } from '@/types';

/** 'coarse' is approximate location only; 'blocked' means the system will not ask again. */
export type LocationPermission = 'granted' | 'coarse' | 'denied' | 'blocked';

export interface LocationSubscription {
  remove(): void;
}

/** A source of position fixes: the phone's GPS, or a simulated trip. */
export interface LocationProvider {
  /** The permission as it is now, without asking the user. */
  checkPermission(): Promise<LocationPermission>;
  /** Asks the user when needed. */
  requestPermission(): Promise<LocationPermission>;
  /** One fix, or null when none can be obtained. `mayPrompt` allows a dialog to turn location on. */
  getCurrent(mayPrompt: boolean): Promise<LocationData | null>;
  watch(onFix: (fix: LocationData) => void, onError: (message: string) => void): Promise<LocationSubscription>;
}
