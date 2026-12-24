import * as Location from 'expo-location';

import type { LocationData } from '@/types';

import type { LocationPermission, LocationProvider, LocationSubscription } from './LocationProvider';

function toFix(l: Location.LocationObject): LocationData {
  const { latitude, longitude, accuracy, heading, speed } = l.coords;
  return {
    lat: latitude,
    lng: longitude,
    timestamp: l.timestamp,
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

/** The phone's fused location provider, through expo-location. Foreground only for now. */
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
      if (last) return toFix(last);
      return toFix(await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: mayPrompt }));
    } catch {
      return null;
    }
  }

  async watch(onFix: (fix: LocationData) => void, onError: (message: string) => void): Promise<LocationSubscription> {
    // One fix a second, also while standing: without them the speed would stay at its last value
    // at a red light, and the band would take the silence for a lost phone.
    return Location.watchPositionAsync(
      { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
      (l) => onFix(toFix(l)),
      onError,
    );
  }
}
