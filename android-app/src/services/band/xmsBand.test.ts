import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { XmsBandConnection } from './xmsBand';

vi.mock('expo', () => ({ requireOptionalNativeModule: () => null }));

const FOUND = { id: 'band', name: 'Band', appInstalled: true, companion: null, listed: true };
const never = () => new Promise<never>(() => {});
const STOP = { t: 'stop' } as const;

function make() {
  const native = {
    isCompanionInstalled: () => true,
    connect: vi.fn((_id: string | null): Promise<typeof FOUND> => Promise.resolve(FOUND)),
    launchBandApp: vi.fn(async () => true),
    send: vi.fn((_text: string): Promise<boolean> => Promise.resolve(true)),
    disconnect: vi.fn((): Promise<boolean> => Promise.resolve(true)),
    addListener: vi.fn((_event: string, _listener: unknown) => ({ remove: () => {} })),
  };
  return { native, link: new XmsBandConnection(native, () => '') };
}

describe('XmsBandConnection', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('gives up an attempt that is never answered, and can try again', async () => {
    const { native, link } = make();
    native.connect.mockImplementationOnce(never);
    const first = link.connect();
    expect(link.connect()).toBe(link.connect());
    await vi.advanceTimersByTimeAsync(59_000);
    // Long enough for the user to answer the permission prompt.
    expect(link.getConnection().status).toBe('connecting');
    await vi.advanceTimersByTimeAsync(1000);
    await first;
    expect(link.getConnection().status).toBe('error');
    expect(link.getConnection().detail).toContain('NODES_FAILED');
    expect(native.connect).toHaveBeenCalledTimes(1);

    await link.connect();
    expect(native.connect).toHaveBeenCalledTimes(2);
    expect(link.getConnection().status).toBe('connected');
  });

  it('ignores the late answer to an attempt that was given up', async () => {
    const { native, link } = make();
    let answer = (_: typeof FOUND) => {};
    native.connect.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const first = link.connect();
    await link.disconnect();
    expect(link.getConnection().status).toBe('disconnected');

    native.connect.mockImplementationOnce(never);
    void link.connect();
    answer({ ...FOUND, name: 'old' });
    await first;
    expect(link.getConnection().status).toBe('connecting');
    // The attempt that is still running is the one a second caller gets.
    void link.connect();
    expect(native.connect).toHaveBeenCalledTimes(2);
  });

  it('counts messages that are never confirmed as failed', async () => {
    const { native, link } = make();
    await link.connect();
    native.send.mockImplementation(never);
    for (let i = 0; i < 3; i++) {
      const sent = link.sendNavigation(STOP);
      await vi.advanceTimersByTimeAsync(5000);
      expect(await sent).toBe(false);
    }
    expect(link.getConnection().status).toBe('disconnected');
  });

  it('does not hold a new link responsible for a message sent over the old one', async () => {
    const { native, link } = make();
    await link.connect();
    native.send.mockImplementation(never);
    const old = [link.sendNavigation(STOP), link.sendNavigation(STOP), link.sendNavigation(STOP)];
    await link.connect();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await Promise.all(old)).toEqual([false, false, false]);
    expect(link.getConnection()).toMatchObject({ status: 'connected' });
  });

  it('finishes disconnecting when the native side does not answer', async () => {
    const { native, link } = make();
    await link.connect();
    native.disconnect.mockImplementation(never);
    const done = link.disconnect();
    await vi.advanceTimersByTimeAsync(5000);
    await done;
    expect(link.getConnection().status).toBe('disconnected');
  });

  it('stays closed while it is on hold', async () => {
    const { native, link } = make();
    await link.connect();
    await link.hold(true);
    expect(native.disconnect).toHaveBeenCalledOnce();
    await link.connect();
    expect(native.connect).toHaveBeenCalledTimes(1);
    expect(link.getConnection().status).toBe('disconnected');

    await link.hold(false);
    await link.connect();
    expect(link.getConnection().status).toBe('connected');
  });
});
