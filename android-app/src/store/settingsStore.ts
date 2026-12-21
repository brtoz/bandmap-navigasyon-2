import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { DEFAULT_BAND_DISPLAY_SETTINGS, DEFAULT_MAP_SETTINGS, DEFAULT_NAVIGATION_SETTINGS } from '@/config';
import type { BandDisplaySettings, MapSettings, NavigationSettings, Place, TravelMode } from '@/types';

const MAX_RECENT = 8;

interface SettingsState {
  navigation: NavigationSettings;
  bandDisplay: BandDisplaySettings;
  map: MapSettings;
  recent: Place[];
  simulate: boolean;
  /** Band device id typed in by the user, for a band Mi Fitness does not list. */
  bandDeviceId: string;
  setMode(mode: TravelMode): void;
  updateNavigation(patch: Partial<NavigationSettings>): void;
  toggleAlertDistance(mode: TravelMode, metres: number): void;
  updateBandDisplay(patch: Partial<BandDisplaySettings>): void;
  updateMap(patch: Partial<MapSettings>): void;
  addRecent(place: Place): void;
  setSimulate(on: boolean): void;
  setBandDeviceId(id: string): void;
  reset(): void;
}

/** User settings and recent destinations, saved on the device. */
export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      navigation: DEFAULT_NAVIGATION_SETTINGS,
      bandDisplay: DEFAULT_BAND_DISPLAY_SETTINGS,
      map: DEFAULT_MAP_SETTINGS,
      recent: [],
      simulate: false,
      bandDeviceId: '',
      setMode: (mode) => set((s) => ({ navigation: { ...s.navigation, mode } })),
      updateNavigation: (patch) => set((s) => ({ navigation: { ...s.navigation, ...patch } })),
      toggleAlertDistance: (mode, metres) =>
        set((s) => {
          const current = s.navigation.alertDistances[mode];
          const next = current.includes(metres) ? current.filter((d) => d !== metres) : [...current, metres];
          next.sort((a, b) => b - a);
          return { navigation: { ...s.navigation, alertDistances: { ...s.navigation.alertDistances, [mode]: next } } };
        }),
      updateBandDisplay: (patch) => set((s) => ({ bandDisplay: { ...s.bandDisplay, ...patch } })),
      updateMap: (patch) => set((s) => ({ map: { ...s.map, ...patch } })),
      addRecent: (place) =>
        set((s) => ({ recent: [place, ...s.recent.filter((p) => p.id !== place.id)].slice(0, MAX_RECENT) })),
      setSimulate: (simulate) => set({ simulate }),
      setBandDeviceId: (bandDeviceId) => set({ bandDeviceId }),
      reset: () => set({ navigation: DEFAULT_NAVIGATION_SETTINGS, bandDisplay: DEFAULT_BAND_DISPLAY_SETTINGS, map: DEFAULT_MAP_SETTINGS }),
    }),
    {
      name: 'bandmap-settings',
      version: 2,
      // Version 2: map data is sent by default, because the band now chooses its own view.
      migrate: (persisted, version) => {
        const state = persisted as Partial<SettingsState>;
        if (version < 2 && state.bandDisplay) state.bandDisplay = { ...state.bandDisplay, mode: 'map' };
        return state as SettingsState;
      },
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ navigation, bandDisplay, map, recent, simulate, bandDeviceId }) => ({ navigation, bandDisplay, map, recent, simulate, bandDeviceId }),
    },
  ),
);
