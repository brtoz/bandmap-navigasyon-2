import { band } from '@/services';
import { useBandApp } from '@/store/bandAppStore';
import { useSettings } from '@/store/settingsStore';

/**
 * Tries the band once, as soon as everything saved is loaded: before that the device id typed in
 * by the user is not known, nor whether the link has to stay free for an install. Returns a
 * function that cancels a wait still going on.
 */
export function autoConnectBand(): () => void {
  const saved = [useSettings.persist, useBandApp.persist];
  let waiting = true;
  const connect = () => {
    if (!waiting || !saved.every((s) => s.hasHydrated())) return;
    waiting = false;
    if (useSettings.getState().bandDisplay.autoReconnect && !useBandApp.getState().leaveLinkFree) void band.connect();
  };
  const stops = saved.map((s) => s.onFinishHydration(connect));
  connect();
  return () => {
    waiting = false;
    for (const stop of stops) stop();
  };
}
