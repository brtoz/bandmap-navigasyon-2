import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface BandAppState {
  /** What this phone last installed. The band may differ if it was changed some other way. */
  installed: { versionCode: number; versionName: string } | null;
  /**
   * The last install failed because the link was taken. Until one succeeds or the user connects,
   * BandMap does not connect when it starts: that would start Mi Fitness, which takes the link.
   */
  leaveLinkFree: boolean;
}

/** What has to be remembered about installing the band app, saved on the device. */
export const useBandApp = create<BandAppState>()(
  persist((): BandAppState => ({ installed: null, leaveLinkFree: false }), {
    name: 'bandmap-band-app',
    storage: createJSONStorage(() => AsyncStorage),
  }),
);
