import * as Location from 'expo-location';

import type { LocationData } from '@/types';

import { tripNative } from '../trip/tripService';

import type { LocationPermission, LocationProvider, LocationSubscription } from './LocationProvider';

type Coords = Pick<Location.LocationObjectCoords, 'latitude' | 'longitude' | 'accuracy' | 'heading' | 'speed'>;

function toFix({ latitude, longitude, accuracy, heading, speed }: Coords, timestamp: number): LocationData {
  return {
    lat: latitude,
    lng: longitude,
    timestamp,
    ...(accuracy !== null ? { accuracy } : {}),
    // Android reports heading and speed as -1 or 0 when it has none; only trust them in motion.
    ...(heading !== null && heading >= 0 && speed !== null && speed > 0.5 ? { heading } : {}),
    ...(speed !== null && speed >= 0 ? { speed } : {}),
  };
}

function toPermission(result: Location.LocationPermissionResponse): LocationPermission {
  // Android counts approximate location as granted. Its fixes can be kilometres off.
  if (result.granted) return result.android?.accuracy === 'coarse' ? 'coarse' : 'granted';
  return result.canAskAgain ? 'denied' : 'blocked';
}

/** The phone's fused location provider, through expo-location, and for trips through our own service. */
export class DeviceLocationProvider implements LocationProvider {
  async checkPermission(): Promise<LocationPermission> {
    return toPermission(await Location.getForegroundPermissionsAsync());
  }

  async requestPermission(): Promise<LocationPermission> {
    return toPermission(await Location.requestForegroundPermissionsAsync());
  }

  async getCurrent(mayPrompt: boolean): Promise<LocationData | null> {
    try {
      const last = await Location.getLastKnownPositionAsync({ maxAge: 60_000 });
      if (last) return toFix(last.coords, last.timestamp);
      const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: mayPrompt });
      return toFix(now.coords, now.timestamp);
    } catch {
      return null;
    }
  }

  async watch(onFix: (fix: LocationData) => void, onError: (message: string) => void): Promise<LocationSubscription> {
    // One fix a second, also while standing: without them the speed would stay at its last value
    // at a red light, and the band would take the silence for a lost phone.
    if (!tripNative) return this.watchOnScreen(onFix, onError);
    // Offers to turn location on when it is off; rejects when the user declines.
    await Location.enableNetworkProviderAsync();
    const native = tripNative;
    const listener = native.addListener('onTripFix', (l) => onFix(toFix(l, l.timestamp)));
    try {
      await native.watch();
    } catch (e) {
      listener.remove();
      throw e;
    }
    return {
      remove: () => {
        listener.remove();
        native.unwatch().catch(() => {});
      },
    };
  }

  /** expo-location's watch, which pauses while the app is not on screen. For the browser build. */
  private watchOnScreen(onFix: (fix: LocationData) => void, onError: (message: string) => void): Promise<LocationSubscription> {
    return Location.watchPositionAsync(
      { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
      (l) => onFix(toFix(l.coords, l.timestamp)),
      onError,
    );
  }
}
