import { beforeEach, expect, it, vi } from 'vitest';

const saved = vi.hoisted(() => ({ release: {} as Record<string, (value: string | null) => void>, seenId: [] as string[] }));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => new Promise<string | null>((resolve) => (saved.release[key] = resolve)),
    setItem: async () => {},
    removeItem: async () => {},
  },
}));
vi.mock('@/services', async () => {
  const { useSettings } = await import('@/store/settingsStore');
  return { band: { connect: async () => void saved.seenId.push(useSettings.getState().bandDeviceId) } };
});

const settings = (autoReconnect = true) =>
  saved.release['bandmap-settings'](JSON.stringify({ version: 2, state: { bandDeviceId: 'typed-id', bandDisplay: { autoReconnect } } }));
const bandApp = (state: object | null) => saved.release['bandmap-band-app'](state && JSON.stringify({ version: 0, state }));

async function load() {
  const { autoConnectBand } = await import('./autoConnectBand');
  const { useBandApp } = await import('@/store/bandAppStore');
  const { useSettings } = await import('@/store/settingsStore');
  const loaded = () => vi.waitFor(() => expect(useBandApp.persist.hasHydrated() && useSettings.persist.hasHydrated()).toBe(true));
  return { autoConnectBand, useBandApp, useSettings, loaded };
}

beforeEach(() => {
  saved.seenId = [];
  vi.resetModules();
});

it('connects once everything saved is loaded, not before', async () => {
  const { autoConnectBand, useSettings, loaded } = await load();
  autoConnectBand();
  settings();
  await vi.waitFor(() => expect(useSettings.persist.hasHydrated()).toBe(true));
  expect(saved.seenId).toEqual([]);
  // As saved by a version that did not know the flag yet.
  bandApp({ installed: null });
  await loaded();
  expect(saved.seenId).toEqual(['typed-id']);
  // Already loaded: at once.
  autoConnectBand();
  expect(saved.seenId).toHaveLength(2);
});

it('leaves the band alone when the user switched that off, or when cancelled', async () => {
  const { autoConnectBand, loaded } = await load();
  autoConnectBand()();
  autoConnectBand();
  settings(false);
  bandApp(null);
  await loaded();
  expect(saved.seenId).toEqual([]);
});

it('leaves the link free after an install that found it taken', async () => {
  const { autoConnectBand, useBandApp, loaded } = await load();
  autoConnectBand();
  settings();
  bandApp({ installed: null, leaveLinkFree: true });
  await loaded();
  expect(saved.seenId).toEqual([]);
  useBandApp.setState({ leaveLinkFree: false });
  autoConnectBand();
  expect(saved.seenId).toEqual(['typed-id']);
});
