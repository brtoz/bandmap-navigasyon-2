/** The parts of a zustand store and of React Native's AppState used here. */
interface Store<S> {
  getState(): S;
  subscribe(listener: () => void): () => void;
}
interface Visibility {
  isVisible(): boolean;
  subscribe(listener: () => void): () => void;
}

/**
 * A view of a store that stands still while the app is not on screen, and catches up at once on
 * return. React Native keeps every update made in the meantime and applies them all in the first
 * frame, which after an hour with the phone locked would freeze the app.
 */
export function visibleStore<S>(store: Store<S>, visibility: Visibility): Store<S> {
  let shown = store.getState();
  return {
    getState: () => {
      if (visibility.isVisible()) shown = store.getState();
      return shown;
    },
    subscribe: (listener) => {
      const stopStore = store.subscribe(() => {
        if (visibility.isVisible()) listener();
      });
      const stopVisibility = visibility.subscribe(listener);
      return () => {
        stopStore();
        stopVisibility();
      };
    },
  };
}
