import { useCallback, useEffect, useState } from 'react';

import { deviceLocation } from '@/services';
import { useNavigation } from '@/store/navigationStore';

export type LocationStatus = 'locating' | 'ready' | 'denied' | 'blocked' | 'unavailable';

/** Asks for permission when needed and reads one fix into the store. */
async function locate(): Promise<LocationStatus> {
  const permission = await deviceLocation.requestPermission();
  if (permission !== 'granted') return permission;
  const fix = await deviceLocation.getCurrent();
  if (!fix) return 'unavailable';
  useNavigation.getState().setLocation(fix);
  return 'ready';
}

/** Keeps the store's `location` filled with a current fix and reports why it is missing. */
export function useDeviceLocation() {
  const location = useNavigation((s) => s.location);
  const [status, setStatus] = useState<LocationStatus>(location ? 'ready' : 'locating');

  useEffect(() => {
    let mounted = true;
    locate().then((result) => {
      if (mounted) setStatus(result);
    });
    return () => {
      mounted = false;
    };
  }, []);

  /** For "try again" buttons: shows the locating state while asking again. */
  const refresh = useCallback(async () => {
    setStatus((s) => (s === 'ready' ? s : 'locating'));
    setStatus(await locate());
  }, []);

  return { location, status, refresh };
}
