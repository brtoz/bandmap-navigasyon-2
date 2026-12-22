import { useSyncExternalStore } from 'react';

import type { StringKey } from '@/i18n';
import { band } from '@/services';
import type { BandConnectionStatus } from '@/types';

/** Message for each link status. */
export const BAND_LABEL: Record<BandConnectionStatus, StringKey> = {
  unsupported: 'bandUnsupported',
  disconnected: 'bandDisconnected',
  connecting: 'bandConnecting',
  connected: 'bandConnected',
  app_missing: 'bandAppMissing',
  error: 'bandError',
};


const subscribe = (onChange: () => void) => band.subscribe(onChange);
const snapshot = () => band.getConnection();

/** The band link's current status; re-renders when it changes. */
export function useBandConnection() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
