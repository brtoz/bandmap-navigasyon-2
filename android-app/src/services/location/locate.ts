import type { LocationData } from '@/types';

import type { LocationProvider } from './LocationProvider';

export type LocationStatus = 'locating' | 'ready' | 'coarse' | 'denied' | 'blocked' | 'unavailable';

/**
 * What led to the lookup, which decides whether the user may be asked something:
 * 'open' a screen opened, 'button' the user asked for it, 'resume' the app came back to the front.
 */
export type LocateReason = 'open' | 'button' | 'resume';

/** Checks the permission, asks for it when that is welcome, and reads one fix. */
export async function locate(
  provider: LocationProvider,
  reason: LocateReason,
): Promise<{ status: Exclude<LocationStatus, 'locating'>; fix: LocationData | null }> {
  try {
    let permission = await provider.checkPermission();
    // Closing a system dialog also brings the app back to the front, so asking on 'resume' would
    // loop. Someone who chose approximate location is asked again only from the button.
    if (reason === 'button' ? permission !== 'granted' : reason === 'open' && permission !== 'granted' && permission !== 'coarse') {
      permission = await provider.requestPermission();
    }
    if (permission === 'denied' || permission === 'blocked') return { status: permission, fix: null };
    const fix = await provider.getCurrent(reason !== 'resume');
    if (permission === 'coarse') return { status: 'coarse', fix };
    return { status: fix ? 'ready' : 'unavailable', fix };
  } catch {
    return { status: 'unavailable', fix: null };
  }
}
