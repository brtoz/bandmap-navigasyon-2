import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';

import type { StringKey } from '@/i18n';
import { deviceLocation } from '@/services';
import { locate, type LocateReason, type LocationStatus } from '@/services/location/locate';
import { useNavigation } from '@/store/navigationStore';

import { useVisibleNavigation } from './useVisibleNavigation';

type LocationProblem = Exclude<LocationStatus, 'ready'>;

/** Message for each reason why there is no usable location. */
export const LOCATION_MESSAGE: Record<LocationProblem, StringKey> = {
  locating: 'locating',
  coarse: 'locationCoarse',
  denied: 'locationDenied',
  blocked: 'locationBlocked',
  unavailable: 'locationUnavailable',
};

/** Label of the button that calls `resolve`. */
export const LOCATION_ACTION: Record<Exclude<LocationProblem, 'locating'>, StringKey> = {
  coarse: 'allowPreciseLocation',
  denied: 'allowLocation',
  blocked: 'openSettings',
  unavailable: 'retry',
};

/** Keeps the store's `location` filled with a current fix and reports why it is missing. */
export function useDeviceLocation() {
  const location = useVisibleNavigation((s) => s.location);
  const [status, setStatus] = useState<LocationStatus>(location ? 'ready' : 'locating');
  const busy = useRef(false);
  const mounted = useRef(true);

  const run = useCallback(async (reason: LocateReason) => {
    busy.current = true;
    const { status: next, fix } = await locate(deviceLocation, reason);
    busy.current = false;
    if (fix) useNavigation.getState().setLocation(fix);
    if (mounted.current) setStatus(next);
    return next;
  }, []);

  useEffect(() => {
    mounted.current = true;
    void run('open');
    return () => {
      mounted.current = false;
    };
  }, [run]);

  // The permission or GPS may have been turned on in the system settings meanwhile.
  useEffect(() => {
    if (status === 'ready') return;
    const listener = AppState.addEventListener('change', (state) => {
      // A running trip has its own fixes.
      if (state === 'active' && !busy.current && !useNavigation.getState().activeRoute) void run('resume');
    });
    return () => listener.remove();
  }, [status, run]);

  /** Asks again, also for the permission. Shows the locating state while there is no position. */
  const refresh = useCallback(() => {
    if (!useNavigation.getState().location) setStatus('locating');
    return run('button');
  }, [run]);

  /** For the button shown with a problem: does what can solve it. */
  const resolve = async () => {
    if (status === 'blocked') return void Linking.openSettings();
    const next = await refresh();
    // Android stops offering precise location after a few refusals, and does not say so.
    if (status === 'coarse' && next === 'coarse') void Linking.openSettings();
  };

  return { location, status, refresh, resolve };
}
