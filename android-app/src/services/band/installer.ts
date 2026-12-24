import { requireOptionalNativeModule } from 'expo';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { PermissionsAndroid, Platform } from 'react-native';
import { useStore } from 'zustand';

import { band } from '@/services';
import { useBandApp } from '@/store/bandAppStore';
import { useSettings } from '@/store/settingsStore';

import { createInstallFlow, type InstallProgress, type LogResult } from './installFlow';

/** Where the band app's file can be downloaded, for builds that do not carry it. */
export const RELEASES_URL = 'https://github.com/brtoz/mi-bandmap/releases/latest';

export interface BandAppInfo {
  packageName: string;
  versionCode: number;
  versionName: string;
  size: number;
}

/** The part of the Kotlin module in modules/band-link that installs the band app. */
interface InstallerNative {
  bundledBandApp(): BandAppInfo | null;
  pickMiFitnessLog(): Promise<LogResult>;
  installBandApp(index: number): Promise<{ versionCode: number; alreadyInstalled: boolean }>;
  cancelInstall(): Promise<unknown>;
  forgetBandKey(): void;
  installReport(): string;
  openCompanionSettings(): Promise<boolean>;
  openCompanion(): Promise<boolean>;
  addListener(event: 'onInstallProgress', listener: (e: InstallProgress) => void): { remove(): void };
}

const KEEP_AWAKE_TAG = 'bandmap-install';

const native = requireOptionalNativeModule<InstallerNative>('BandLink');

/** For calls whose failure has no consequence for the user. */
function quietly<T>(call: () => T, otherwise: T): T {
  try {
    return call();
  } catch {
    return otherwise;
  }
}

/** The band app carried by this build; null in the browser and in builds without the file. */
export const bundledBandApp: BandAppInfo | null =
  native && typeof native.bundledBandApp === 'function' ? quietly(() => native.bundledBandApp(), null) : null;

/** Android 12 and later ask the user before an app may talk to a paired device. */
async function allowBluetooth(): Promise<boolean> {
  if (Platform.OS !== 'android' || Platform.Version < 31) return true;
  const answer = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
  return answer === PermissionsAndroid.RESULTS.GRANTED;
}

function unavailable(): Promise<never> {
  return Promise.reject({ code: 'NO_ASSET' });
}

export const installFlow = createInstallFlow({
  pickLog: () => native?.pickMiFitnessLog() ?? unavailable(),
  installBandApp: (index) => native?.installBandApp(index) ?? unavailable(),
  cancelInstall: () => native?.cancelInstall() ?? unavailable(),
  forgetKey: () => quietly(() => native?.forgetBandKey(), undefined),
  report: () => quietly(() => native?.installReport() ?? '', ''),
  onProgress: (listener) => {
    const subscription = native?.addListener('onInstallProgress', listener);
    return () => subscription?.remove();
  },
  allowBluetooth,
  holdLink: (on) => band.hold(on),
  leaveLinkFree: (on) => useBandApp.setState({ leaveLinkFree: on }),
  keepAwake: (on) => {
    (on ? activateKeepAwakeAsync(KEEP_AWAKE_TAG) : deactivateKeepAwake(KEEP_AWAKE_TAG)).catch(() => {});
  },
  saveDeviceId: (id) => useSettings.getState().setBandDeviceId(id),
  saveInstalled: (versionCode) =>
    useBandApp.setState({
      installed: { versionCode, versionName: versionCode === bundledBandApp?.versionCode ? bundledBandApp.versionName : String(versionCode) },
    }),
});

export const useInstallFlow = () => useStore(installFlow.store);

/** Opens Mi Fitness; false when it is not installed. */
export const openCompanion = async (): Promise<boolean> => (await native?.openCompanion().catch(() => false)) ?? false;

/** Opens the system page of Mi Fitness, where it can be force-stopped. */
export const openCompanionSettings = async (): Promise<boolean> => (await native?.openCompanionSettings().catch(() => false)) ?? false;
