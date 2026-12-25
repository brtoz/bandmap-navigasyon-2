import { expect, it, vi } from 'vitest';
import { create } from 'zustand';

import { visibleStore } from './visibleStore';

it('stands still while the app is not on screen and catches up once on return', () => {
  const store = create<{ n: number }>(() => ({ n: 0 }));
  const listeners = new Set<() => void>();
  let visible = true;
  const show = (on: boolean) => {
    visible = on;
    listeners.forEach((l) => l());
  };
  const view = visibleStore(store, { isVisible: () => visible, subscribe: (l) => (listeners.add(l), () => listeners.delete(l)) });
  const listener = vi.fn();
  const stop = view.subscribe(listener);

  store.setState({ n: 1 });
  expect(view.getState().n).toBe(1);
  show(false);
  listener.mockClear();
  for (let n = 2; n < 100; n++) store.setState({ n });
  expect(listener).not.toHaveBeenCalled();
  expect(view.getState().n).toBe(1);
  show(true);
  expect(listener).toHaveBeenCalledOnce();
  expect(view.getState().n).toBe(99);

  stop();
  expect(listeners.size).toBe(0);
});
