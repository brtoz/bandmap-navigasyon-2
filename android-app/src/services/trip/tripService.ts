import { requireOptionalNativeModule } from 'expo';
import { AppRegistry, PermissionsAndroid, Platform } from 'react-native';

import { t } from '@/i18n';

import { NoTripKeeper, type TripKeeper, type TripNotice } from './TripKeeper';

export interface TripFix {
  latitude: number;
  longitude: number;
  timestamp: number;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
}

/** The Kotlin module in modules/trip-service. */
export interface TripServiceNative {
  startTrip(title: string, text: string, end: string, channel: string): Promise<boolean>;
  updateTrip(title: string, text: string): Promise<void>;
  stopTrip(): Promise<void>;
  watch(): Promise<boolean>;
  unwatch(): Promise<void>;
  addListener(event: 'onTripFix', listener: (fix: TripFix) => void): { remove(): void };
  addListener(event: 'onTripEnd', listener: () => void): { remove(): void };
}

/** Null in the browser build. */
export const tripNative = requireOptionalNativeModule<TripServiceNative>('TripService');

// React Native runs timers in the background only while a headless task is active. The native side
// starts this one with the trip and ends it itself, so it has nothing to do and never finishes.
if (tripNative) AppRegistry.registerHeadlessTask('BandMapTrip', () => () => new Promise<void>(() => {}));

class ServiceTripKeeper implements TripKeeper {
  readonly supported = true;
  private shown = '';
  private onEnd: (() => void) | null = null;

  constructor(private native: TripServiceNative) {
    native.addListener('onTripEnd', () => this.onEnd?.());
  }

  async prepare(): Promise<void> {
    if (Number(Platform.Version) < 33) return;
    try {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    } catch {
      // The trip runs without a visible notification as well.
    }
  }

  start(notice: TripNotice, onEnd: () => void): void {
    this.onEnd = onEnd;
    this.shown = `${notice.title}\n${notice.text}`;
    // When Android refuses, the trip still runs while the app is on screen.
    this.native.startTrip(notice.title, notice.text, t('endTrip'), t('tripChannel')).catch(() => {});
  }

  update(notice: TripNotice): void {
    const next = `${notice.title}\n${notice.text}`;
    if (!this.onEnd || next === this.shown) return;
    this.shown = next;
    this.native.updateTrip(notice.title, notice.text).catch(() => {});
  }

  stop(): void {
    if (!this.onEnd) return;
    this.onEnd = null;
    this.native.stopTrip().catch(() => {});
  }
}

export const createTripKeeper = (): TripKeeper => (tripNative ? new ServiceTripKeeper(tripNative) : new NoTripKeeper());
