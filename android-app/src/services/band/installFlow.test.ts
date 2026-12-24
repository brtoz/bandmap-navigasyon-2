import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createInstallFlow, type InstallDeps, type InstallProgress, type LogBand } from './installFlow';

const one: LogBand = { index: 0, deviceId: '1000000001', name: 'Xiaomi Smart Band 11', tail: '34:56', lastSeen: '2030-01-02 10:00:00.000', repaired: false, bonded: true };
const two: LogBand = { ...one, index: 1, deviceId: '1000000002', tail: '77:88', bonded: false };

function setup(overrides: Partial<InstallDeps> = {}) {
  let listener: ((p: InstallProgress) => void) | null = null;
  const mocks = {
    pickLog: vi.fn(async () => ({ status: 'ok', bands: [one] })),
    installBandApp: vi.fn(async () => ({ versionCode: 14, alreadyInstalled: false })),
    cancelInstall: vi.fn(async () => undefined),
    forgetKey: vi.fn(),
    report: vi.fn(() => 'report'),
    onProgress: vi.fn((l: (p: InstallProgress) => void) => {
      listener = l;
      return () => {
        listener = null;
      };
    }),
    allowBluetooth: vi.fn(async () => true),
    holdLink: vi.fn(async (_on: boolean) => undefined),
    leaveLinkFree: vi.fn(),
    keepAwake: vi.fn(),
    saveDeviceId: vi.fn(),
    saveInstalled: vi.fn(),
  };
  const deps = Object.assign(mocks, overrides);
  const flow = createInstallFlow(deps);
  flow.enter();
  return { flow, deps, state: flow.store.getState, progress: (p: InstallProgress) => listener?.(p), listening: () => listener !== null };
}

const failing = (code: string) => vi.fn(async () => Promise.reject(Object.assign(new Error(code), { code })));
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('choosing the log', () => {
  it('takes the only band and saves its device id', async () => {
    const { flow, deps, state } = setup();
    await flow.pick();
    expect(state()).toMatchObject({ phase: 'ready', selected: 0, logError: null });
    expect(deps.saveDeviceId).toHaveBeenCalledExactlyOnceWith('1000000001');
  });

  it('preselects the band that is paired with the phone', async () => {
    const { flow, state } = setup({ pickLog: async () => ({ status: 'choose', bands: [two, one] }) });
    await flow.pick();
    expect(state().selected).toBe(0);
  });

  it('waits for a choice when it cannot tell', async () => {
    const { flow, deps, state } = setup({ pickLog: async () => ({ status: 'choose', bands: [{ ...one, bonded: null }, { ...two, bonded: null }] }) });
    await flow.pick();
    expect(state()).toMatchObject({ phase: 'ready', selected: null });
    expect(deps.saveDeviceId).not.toHaveBeenCalled();
    await flow.install();
    expect(deps.installBandApp).not.toHaveBeenCalled();
    flow.select(1);
    expect(deps.saveDeviceId).toHaveBeenCalledExactlyOnceWith('1000000002');
    await flow.install();
    expect(deps.installBandApp).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('keeps the earlier log when the picker is closed', async () => {
    const pickLog = vi.fn().mockResolvedValueOnce({ status: 'ok', bands: [one] }).mockResolvedValueOnce({ status: 'cancelled', bands: [] });
    const { flow, state } = setup({ pickLog });
    await flow.pick();
    await flow.pick();
    expect(state()).toMatchObject({ phase: 'ready', selected: 0 });
  });

  it('reports a file without a usable band', async () => {
    const { flow, deps, state } = setup({ pickLog: async () => ({ status: 'NO_BAND11', bands: [], models: ['model-x'] }) });
    await flow.pick();
    expect(state()).toMatchObject({ phase: 'idle', logError: 'NO_BAND11', models: ['model-x'], bands: [] });
    expect(deps.forgetKey).toHaveBeenCalled();
  });

  it('drops the key of a log that arrives after the screen was left', async () => {
    let answer: (r: { status: string; bands: LogBand[] }) => void = () => {};
    const { flow, deps, state } = setup({ pickLog: () => new Promise((resolve) => (answer = resolve)) });
    const picking = flow.pick();
    flow.leave();
    deps.forgetKey.mockClear();
    answer({ status: 'ok', bands: [one] });
    await picking;
    expect(state()).toMatchObject({ phase: 'idle', bands: [] });
    expect(deps.forgetKey).toHaveBeenCalledOnce();
  });
});

describe('installing', () => {
  it('releases the link through Mi Fitness first, shows progress and finishes', async () => {
    let finish: (r: { versionCode: number; alreadyInstalled: boolean }) => void = () => {};
    const { flow, deps, state, progress, listening } = setup({ installBandApp: vi.fn(() => new Promise<{ versionCode: number; alreadyInstalled: boolean }>((r) => (finish = r))) });
    await flow.pick();
    const running = flow.install();
    await settle();
    expect(deps.holdLink.mock.calls).toEqual([[true]]);
    progress({ step: 'sending', progress: 0.4 });
    expect(state()).toMatchObject({ phase: 'installing', step: 'sending', progress: 0.4 });
    progress({ step: 'sending', progress: 7 });
    expect(state().progress).toBe(1);
    finish({ versionCode: 14, alreadyInstalled: true });
    await running;
    expect(state()).toMatchObject({ phase: 'done', alreadyInstalled: true, bands: [], report: 'report' });
    expect(deps.saveInstalled).toHaveBeenCalledExactlyOnceWith(14);
    expect(deps.forgetKey).toHaveBeenCalled();
    expect(deps.keepAwake.mock.calls).toEqual([[true], [false]]);
    expect(deps.holdLink.mock.calls).toEqual([[true], [false]]);
    expect(listening()).toBe(false);
  });

  it('stops before the band when Bluetooth is not allowed', async () => {
    const { flow, deps, state } = setup({ allowBluetooth: async () => false });
    await flow.pick();
    await flow.install();
    expect(deps.installBandApp).not.toHaveBeenCalled();
    expect(state()).toMatchObject({ phase: 'ready', installError: 'BT_PERMISSION', report: '' });
  });

  it('keeps the log for another try when the link is busy', async () => {
    const { flow, deps, state } = setup({ installBandApp: failing('LINK_BUSY') });
    await flow.pick();
    deps.forgetKey.mockClear();
    await flow.install();
    expect(state()).toMatchObject({ phase: 'ready', selected: 0, installError: 'LINK_BUSY', report: 'report' });
    expect(deps.forgetKey).not.toHaveBeenCalled();
    await flow.install();
    expect(deps.installBandApp).toHaveBeenCalledTimes(2);
  });

  it('leaves the link alone at the next start until an install succeeds', async () => {
    const installBandApp = vi.fn(async () => ({ versionCode: 14, alreadyInstalled: false }));
    const { flow, deps } = setup({ installBandApp });
    await flow.pick();
    installBandApp.mockRejectedValueOnce({ code: 'BT_OFF' });
    await flow.install();
    expect(deps.leaveLinkFree).not.toHaveBeenCalled();
    installBandApp.mockRejectedValueOnce({ code: 'LINK_BUSY' });
    await flow.install();
    expect(deps.leaveLinkFree.mock.calls).toEqual([[true]]);
    await flow.install();
    expect(deps.leaveLinkFree.mock.calls).toEqual([[true], [false]]);
  });

  it('drops a key the band refused', async () => {
    const { flow, deps, state } = setup({ installBandApp: failing('WRONG_KEY') });
    await flow.pick();
    deps.forgetKey.mockClear();
    await flow.install();
    expect(state()).toMatchObject({ phase: 'idle', selected: null, installError: 'WRONG_KEY', report: 'report' });
    expect(deps.forgetKey).toHaveBeenCalledOnce();
  });

  it('goes on when the screen is left, and drops the key if it then fails', async () => {
    let refuse: (e: unknown) => void = () => {};
    const { flow, deps, state } = setup({ installBandApp: vi.fn(() => new Promise<never>((_, reject) => (refuse = reject))) });
    await flow.pick();
    const running = flow.install();
    await settle();
    deps.forgetKey.mockClear();
    flow.leave();
    expect(state().phase).toBe('installing');
    expect(deps.forgetKey).not.toHaveBeenCalled();
    refuse({ code: 'LINK_LOST' });
    await running;
    expect(state()).toMatchObject({ phase: 'idle', installError: 'LINK_LOST', bands: [] });
    expect(deps.forgetKey).toHaveBeenCalledOnce();
  });

  it('stops without touching the link when cancelled during the permission question', async () => {
    for (const wait of [1_000, 20_000]) {
      let allow: (ok: boolean) => void = () => {};
      const { flow, deps, state } = setup({ allowBluetooth: () => new Promise((resolve) => (allow = resolve)) });
      await flow.pick();
      const running = flow.install();
      await settle();
      await flow.cancel();
      await vi.advanceTimersByTimeAsync(wait);
      allow(true);
      await running;
      expect(state()).toMatchObject({ phase: 'ready', installError: 'CANCELLED', cancelling: false });
      expect(deps.holdLink.mock.calls).toEqual([[false]]);
      expect(deps.keepAwake).toHaveBeenLastCalledWith(false);
      expect(deps.installBandApp).not.toHaveBeenCalled();
    }
  });

  it('does not wait forever for a cancelled install', async () => {
    const { flow, deps, state } = setup({ installBandApp: vi.fn(() => new Promise<never>(() => {})) });
    await flow.pick();
    void flow.install();
    await settle();
    await flow.cancel();
    expect(deps.cancelInstall).toHaveBeenCalledOnce();
    expect(state()).toMatchObject({ phase: 'installing', cancelling: true });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(state()).toMatchObject({ phase: 'ready', installError: 'CANCELLED', cancelling: false });
    expect(deps.keepAwake).toHaveBeenLastCalledWith(false);
    expect(deps.holdLink).toHaveBeenLastCalledWith(false);
  });
});
