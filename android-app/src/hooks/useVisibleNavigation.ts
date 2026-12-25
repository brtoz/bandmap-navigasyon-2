import { useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { useNavigation } from '@/store/navigationStore';

import { visibleStore } from './visibleStore';

const visibility = {
  // 'inactive' and an unknown state count as visible: better one update too many than a still map.
  isVisible: () => AppState.currentState !== 'background',
  subscribe: (listener: () => void) => {
    const subscription = AppState.addEventListener('change', listener);
    return () => subscription.remove();
  },
};

/** Like useNavigation, for screens that stay mounted during a trip: no updates while nobody can see them. */
export function useVisibleNavigation<T>(select: (state: ReturnType<typeof useNavigation.getState>) => T): T {
  // One per screen, so that a screen opened just as the phone is locked starts from the present state.
  const [view] = useState(() => visibleStore(useNavigation, visibility));
  return useSyncExternalStore(view.subscribe, () => select(view.getState()), () => select(view.getState()));
}
