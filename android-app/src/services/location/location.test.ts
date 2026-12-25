import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LocationData } from '@/types';

import { DeviceLocationProvider } from './deviceLocation';
import { locate } from './locate';
import type { LocationPermission, LocationProvider } from './LocationProvider';

const expoLocation = vi.hoisted(() => ({
  getForegroundPermissionsAsync: vi.fn(),
  requestForegroundPermissionsAsync: vi.fn(),
  getLastKnownPositionAsync: vi.fn(),
  getCurrentPositionAsync: vi.fn(),
  enableNetworkProviderAsync: vi.fn(),
  Accuracy: { Balanced: 3, BestForNavigation: 6 },
}));
vi.mock('expo-location', () => expoLocation);
const trip = vi.hoisted(() => ({ watch: vi.fn(), unwatch: vi.fn(), addListener: vi.fn(), removed: vi.fn() }));
vi.mock('../trip/tripService', () => ({ tripNative: trip }));

const FIX: LocationData = { lat: 41, lng: 29, timestamp: 1 };

/** A provider with the permission `now`, which becomes `answer` once the user is asked. */
function provider(now: LocationPermission, answer = now, fix: LocationData | null = FIX) {
  return {
    checkPermission: vi.fn(async () => now),
    requestPermission: vi.fn(async () => answer),
    getCurrent: vi.fn(async () => fix),
    watch: vi.fn(),
  } satisfies LocationProvider;
}

describe('locate', () => {
  it('asks for a missing permission when a screen opens', async () => {
    const p = provider('denied', 'granted');
    expect(await locate(p, 'open')).toEqual({ status: 'ready', fix: FIX });
    expect(p.requestPermission).toHaveBeenCalledOnce();
  });

  it('never asks or prompts when the app comes back to the front', async () => {
    const refused = provider('blocked');
    expect(await locate(refused, 'resume')).toEqual({ status: 'blocked', fix: null });
    expect(refused.requestPermission).not.toHaveBeenCalled();

    const granted = provider('granted');
    expect((await locate(granted, 'resume')).status).toBe('ready');
    expect(granted.getCurrent).toHaveBeenCalledWith(false);
  });

  it('reports approximate location, and asks for the precise one only from the button', async () => {
    const p = provider('coarse', 'granted');
    expect(await locate(p, 'open')).toEqual({ status: 'coarse', fix: FIX });
    expect(p.requestPermission).not.toHaveBeenCalled();
    expect((await locate(p, 'button')).status).toBe('ready');
  });

  it('is unavailable without a fix and when the system call fails', async () => {
    expect((await locate(provider('granted', 'granted', null), 'open')).status).toBe('unavailable');
    const p = provider('granted');
    p.checkPermission.mockRejectedValue(new Error('no permissions module'));
    expect(await locate(p, 'open')).toEqual({ status: 'unavailable', fix: null });
  });
});

describe('DeviceLocationProvider', () => {
  const device = new DeviceLocationProvider();
  beforeEach(() => vi.resetAllMocks());

  it('tells approximate, precise and refused permission apart', async () => {
    const answer = (value: object) => expoLocation.getForegroundPermissionsAsync.mockResolvedValueOnce(value);
    answer({ granted: true, canAskAgain: true, android: { accuracy: 'coarse' } });
    expect(await device.checkPermission()).toBe('coarse');
    answer({ granted: true, canAskAgain: true, android: { accuracy: 'fine' } });
    expect(await device.checkPermission()).toBe('granted');
    // The web build has no `android` part.
    answer({ granted: true, canAskAgain: true });
    expect(await device.checkPermission()).toBe('granted');
    answer({ granted: false, canAskAgain: true, android: { accuracy: 'none' } });
    expect(await device.checkPermission()).toBe('denied');
    answer({ granted: false, canAskAgain: false, android: { accuracy: 'none' } });
    expect(await device.checkPermission()).toBe('blocked');
    expect(expoLocation.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('opens the dialog to turn location on only when allowed', async () => {
    expoLocation.getCurrentPositionAsync.mockRejectedValue(new Error('location is off'));
    expect(await device.getCurrent(false)).toBeNull();
    expect(expoLocation.getCurrentPositionAsync).toHaveBeenCalledWith(expect.objectContaining({ mayShowUserSettingsDialog: false }));
  });

  describe('watching during a trip', () => {
    beforeEach(() => {
      trip.addListener.mockReturnValue({ remove: trip.removed });
      trip.unwatch.mockResolvedValue(undefined);
      trip.watch.mockResolvedValue(true);
      expoLocation.enableNetworkProviderAsync.mockResolvedValue(undefined);
    });

    it('takes fixes from the service that outlives the screen, until removed', async () => {
      const fixes: LocationData[] = [];
      const watch = await device.watch((fix) => fixes.push(fix), () => {});
      const emit = trip.addListener.mock.calls[0][1];
      emit({ latitude: 41, longitude: 29, timestamp: 5, accuracy: 4, heading: 90, speed: 10 });
      emit({ latitude: 41, longitude: 29, timestamp: 6, accuracy: null, heading: null, speed: null });
      expect(fixes).toEqual([{ lat: 41, lng: 29, timestamp: 5, accuracy: 4, heading: 90, speed: 10 }, { lat: 41, lng: 29, timestamp: 6 }]);
      watch.remove();
      expect(trip.removed).toHaveBeenCalledOnce();
      expect(trip.unwatch).toHaveBeenCalledOnce();
    });

    it('fails, leaving no listener, when location stays off or is refused', async () => {
      expoLocation.enableNetworkProviderAsync.mockRejectedValueOnce(new Error('declined'));
      await expect(device.watch(() => {}, () => {})).rejects.toThrow('declined');
      expect(trip.addListener).not.toHaveBeenCalled();
      trip.watch.mockRejectedValueOnce(new Error('refused'));
      await expect(device.watch(() => {}, () => {})).rejects.toThrow('refused');
      expect(trip.removed).toHaveBeenCalledOnce();
    });
  });
});
