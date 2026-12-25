import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_BAND_DISPLAY_SETTINGS, DEFAULT_NAVIGATION_SETTINGS } from '@/config';
import type { BandNavMessage, BandStopMessage } from '@/navigation-engine';
import { useNavigation } from '@/store/navigationStore';
import type { LocationData, NavigationRoute } from '@/types';
import { cumulativeDistances } from '@/utils/geo';

import { navigationSession } from './session';

const mocks = vi.hoisted(() => ({
  watchers: new Set<(fix: unknown) => void>(),
  watch: vi.fn(),
  getRoutes: vi.fn(),
  estimate: vi.fn(),
  send: vi.fn(),
  connect: vi.fn(),
  keep: vi.fn(),
  notice: vi.fn(),
  release: vi.fn(),
  status: 'connected',
  autoReroute: true,
}));

vi.mock('@/services', () => ({
  band: { getConnection: () => ({ status: mocks.status, device: null }), sendNavigation: mocks.send, connect: mocks.connect },
  buildings: { near: () => [] },
  deviceLocation: { watch: mocks.watch },
  routing: { getRoutes: mocks.getRoutes },
  speedLimitEstimates: { estimate: mocks.estimate },
  tripKeeper: { start: mocks.keep, update: mocks.notice, stop: mocks.release },
}));
vi.mock('@/store/settingsStore', () => ({
  useSettings: { getState: () => ({ navigation: { ...DEFAULT_NAVIGATION_SETTINGS, autoReroute: mocks.autoReroute }, bandDisplay: DEFAULT_BAND_DISPLAY_SETTINGS }) },
}));

const M = 1 / 111_195;

/** 2 km due east along the equator, displaced northwards. */
function east(id: string, north = 0): NavigationRoute {
  const geometry = Array.from({ length: 21 }, (_, i) => ({ lat: north * M, lng: i * 100 * M }));
  const cumulative = cumulativeDistances(geometry);
  const distance = cumulative[20];
  return {
    id, provider: 'test', mode: 'driving', destination: geometry[20], geometry, cumulative, distance, duration: 200, crossings: [],
    steps: [
      { startIndex: 0, startDistance: 0, distance, duration: 200, name: 'A', maneuver: { type: 'depart', location: geometry[0] } },
      { startIndex: 20, startDistance: distance, distance: 0, duration: 0, name: '', maneuver: { type: 'arrive', location: geometry[20] } },
    ],
  } as unknown as NavigationRoute;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const nav = () => useNavigation.getState();
const settle = () => vi.advanceTimersByTimeAsync(0);

/** One fix, a second after the last one. */
async function fix(along: number, north = 0, more: Partial<LocationData> = {}) {
  await vi.advanceTimersByTimeAsync(1000);
  for (const w of mocks.watchers) w({ lat: north * M, lng: along * M, accuracy: 5, timestamp: Date.now(), ...more });
  await settle();
}

const messages = () => mocks.send.mock.calls.map(([m]) => m as BandNavMessage | BandStopMessage);
const navMessages = () => messages().filter((m): m is BandNavMessage => m.t === 'nav');

// The session is one object for the whole app: each test runs an hour later than the one before,
// so that the pauses between its requests are over.
let clock = 1_700_000_000_000;

beforeEach(() => {
  vi.useFakeTimers({ now: (clock += 3_600_000) });
  vi.clearAllMocks();
  mocks.watchers.clear();
  mocks.status = 'connected';
  mocks.autoReroute = true;
  mocks.watch.mockImplementation(async (onFix: (fix: unknown) => void) => {
    mocks.watchers.add(onFix);
    return { remove: () => void mocks.watchers.delete(onFix) };
  });
  mocks.getRoutes.mockImplementation(async () => [east('new', 300)]);
  mocks.estimate.mockImplementation(async () => {});
  mocks.send.mockImplementation(async () => true);
  mocks.connect.mockImplementation(async () => {});
});

afterEach(() => {
  navigationSession.stop();
  vi.useRealTimers();
});

describe('a new route still on its way', () => {
  it('does not undo an arrival', async () => {
    const answer = deferred<NavigationRoute[]>();
    mocks.getRoutes.mockReturnValueOnce(answer.promise);
    await navigationSession.start(east('old'), false);
    for (const along of [0, 400, 600, 1000, 1400, 1800, 1900]) await fix(along);
    for (let i = 0; i < 3; i++) await fix(1950, 90);
    expect(nav().nav?.status).toBe('off_route');
    expect(nav().rerouting).toBe(true);

    await fix(1990);
    expect(nav().nav?.status).toBe('arrived');
    expect(nav().rerouting).toBe(false);
    expect(mocks.getRoutes.mock.calls[0][0].signal.aborted).toBe(true);
    answer.resolve([east('late', 300)]);
    await settle();
    expect(nav().nav?.status).toBe('arrived');
    expect(nav().activeRoute?.id).toBe('old');
    expect(nav().rerouting).toBe(false);
  });

  it('does not replace a route the traveller is back on, whose details are fetched again', async () => {
    const answer = deferred<NavigationRoute[]>();
    mocks.getRoutes.mockReturnValueOnce(answer.promise);
    mocks.estimate.mockImplementation(() => new Promise(() => {}));
    await navigationSession.start(east('old'), false);
    await fix(0);
    for (let i = 0; i < 3; i++) await fix(50, 200);
    expect(nav().rerouting).toBe(true);
    expect(mocks.estimate).toHaveBeenCalledTimes(1);
    expect(mocks.estimate.mock.calls[0][2].aborted).toBe(true);

    await fix(100);
    expect(nav().rerouting).toBe(false);
    expect(mocks.estimate).toHaveBeenCalledTimes(2);
    expect(mocks.estimate.mock.calls[1][0].id).toBe('old');
    expect(mocks.estimate.mock.calls[1][2].aborted).toBe(false);
    answer.resolve([east('late', 300)]);
    await settle();
    expect(nav().activeRoute?.id).toBe('old');
    expect(nav().nav?.distanceRemaining).toBeCloseTo(1900, 0);
  });

  it('does not touch the next trip', async () => {
    const answer = deferred<NavigationRoute[]>();
    mocks.getRoutes.mockReturnValueOnce(answer.promise);
    await navigationSession.start(east('old'), false);
    await fix(0);
    for (let i = 0; i < 3; i++) await fix(50, 200);
    await navigationSession.start(east('next'), false);
    answer.reject(new Error('offline'));
    await settle();
    expect(nav().activeRoute?.id).toBe('next');
    expect(nav().rerouteFailed).toBe(false);
  });
});

describe('leaving the route', () => {
  it('takes the new route', async () => {
    await navigationSession.start(east('old'), false);
    await fix(0);
    for (let i = 0; i < 3; i++) await fix(50, 300);
    expect(nav().activeRoute?.id).toBe('new');
    expect(nav().nav?.status).toBe('navigating');
    expect(nav()).toMatchObject({ rerouting: false, rerouteFailed: false });
  });

  it('says that no new route was found until there is one or the traveller is back', async () => {
    mocks.getRoutes.mockRejectedValue(new Error('offline'));
    await navigationSession.start(east('old'), false);
    await fix(0);
    for (let i = 0; i < 3; i++) await fix(50, 300);
    expect(nav()).toMatchObject({ rerouting: false, rerouteFailed: true });
    await fix(60);
    expect(nav().rerouteFailed).toBe(false);

    for (let i = 0; i < 10; i++) await fix(50, 300);
    expect(nav().rerouteFailed).toBe(true);
    mocks.getRoutes.mockImplementation(async () => [east('new', 300)]);
    for (let i = 0; i < 10; i++) await fix(50, 300);
    expect(nav()).toMatchObject({ rerouteFailed: false, activeRoute: { id: 'new' } });
  });

  it('forgets the failure when the trip ends', async () => {
    mocks.getRoutes.mockRejectedValue(new Error('offline'));
    await navigationSession.start(east('old'), false);
    await fix(0);
    for (let i = 0; i < 3; i++) await fix(50, 300);
    navigationSession.stop();
    expect(nav().rerouteFailed).toBe(false);
  });

  it('is not assumed, nor a route asked for, on a position good to a kilometre', async () => {
    mocks.getRoutes.mockRejectedValue(new Error('offline'));
    await navigationSession.start(east('old'), false);
    await fix(0);
    for (let i = 0; i < 10; i++) await fix(50, 300, { accuracy: 1500 });
    expect(nav().nav?.status).toBe('navigating');
    for (let i = 0; i < 3; i++) await fix(50, 300);
    expect(mocks.getRoutes).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 20; i++) await fix(50, 300, { accuracy: 1500 });
    expect(mocks.getRoutes).toHaveBeenCalledTimes(1);
  });

  it('is no reason for alarms in a car park beside the road', async () => {
    mocks.getRoutes.mockImplementation(async () => [east('again')]);
    await navigationSession.start(east('old'), false);
    for (let i = 0; i < 60; i++) await fix(0, 80);
    expect(mocks.getRoutes).not.toHaveBeenCalled();
    expect(navMessages().some((m) => m.vib || m.o)).toBe(false);
  });

  it('asks for a route in the direction of travel after going the wrong way', async () => {
    const answer = deferred<NavigationRoute[]>();
    mocks.getRoutes.mockReturnValueOnce(answer.promise);
    await navigationSession.start(east('old'), false);
    await fix(480);
    for (let i = 0; i < 10; i++) await fix(480 - i * 15, 0, { speed: 15, heading: 270 });
    // The request survives the fixes on the same road that follow it.
    expect(mocks.getRoutes).toHaveBeenCalledTimes(1);
    expect(mocks.getRoutes.mock.calls[0][0]).toMatchObject({ heading: 270 });
    expect(mocks.getRoutes.mock.calls[0][0].signal.aborted).toBe(false);
    answer.resolve([east('round')]);
    await settle();
    expect(nav().activeRoute?.id).toBe('round');
  });
});

describe('starting', () => {
  it('twice in a row leaves one watch, and none after stopping', async () => {
    const gates = [deferred<void>(), deferred<void>()];
    let calls = 0;
    mocks.watch.mockImplementation(async (onFix: (fix: unknown) => void) => {
      mocks.watchers.add(onFix);
      await gates[calls++].promise;
      return { remove: () => void mocks.watchers.delete(onFix) };
    });
    const starts = [navigationSession.start(east('a'), false), navigationSession.start(east('b'), false)];
    // A fix from the first watch is not the second trip's.
    [...mocks.watchers][0]({ lat: 0, lng: 700 * M, timestamp: Date.now() });
    expect(nav().nav?.distanceRemaining).toBeCloseTo(2000, 0);
    gates[1].resolve();
    gates[0].resolve();
    await Promise.all(starts);
    expect(mocks.watchers.size).toBe(1);
    expect(nav().activeRoute?.id).toBe('b');
    navigationSession.stop();
    expect(mocks.watchers.size).toBe(0);
  });

  it('leaves nothing behind when the location watch is refused', async () => {
    mocks.watch.mockRejectedValue(new Error('LocationSettingsUnsatisfied'));
    await expect(navigationSession.start(east('a'), false)).rejects.toThrow('LocationSettingsUnsatisfied');
    expect(nav()).toMatchObject({ activeRoute: null, nav: null, rerouting: false });
    mocks.send.mockClear();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('that is refused late does not end the trip started after it', async () => {
    const refused = deferred<never>();
    mocks.watch.mockReturnValueOnce(refused.promise);
    const first = navigationSession.start(east('a'), false);
    await navigationSession.start(east('b'), false);
    refused.reject(new Error('refused'));
    await expect(first).rejects.toThrow('refused');
    expect(nav().activeRoute?.id).toBe('b');
    expect(mocks.watchers.size).toBe(1);
  });
});

describe('the band', () => {
  const arrive = async () => {
    for (const along of [0, 400, 800, 1200, 1600, 1900]) await fix(along);
    mocks.send.mockClear();
    await fix(1990);
    expect(nav().nav?.status).toBe('arrived');
  };

  it('keeps hearing from the phone after arrival, with one vibration, until the trip is closed', async () => {
    await navigationSession.start(east('a'), false);
    await arrive();
    await vi.advanceTimersByTimeAsync(60_000);
    const sent = navMessages();
    expect(sent.length).toBeGreaterThanOrEqual(4);
    expect(sent.length).toBeLessThanOrEqual(7);
    expect(sent.every((m) => m.m === 'arrive' && m.d === 0)).toBe(true);
    expect(sent.map((m) => m.vib)).toEqual([2, ...sent.slice(1).map(() => undefined)]);
    navigationSession.stop();
    expect(messages().at(-1)).toEqual({ t: 'stop' });
    const count = mocks.send.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.send).toHaveBeenCalledTimes(count);
  });

  it('gets the arrival again when it could not be delivered', async () => {
    await navigationSession.start(east('a'), false);
    for (const along of [0, 400, 800, 1200, 1600, 1900]) await fix(along);
    mocks.send.mockClear();
    mocks.send.mockResolvedValueOnce(false);
    await fix(1990);
    // Not in a tight loop.
    expect(navMessages()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(6000);
    expect(navMessages().map((m) => [m.m, m.vib])).toEqual([['arrive', 2], ['arrive', 2]]);
  });

  it('gets the arrival when an earlier message is never confirmed', async () => {
    await navigationSession.start(east('a'), false);
    for (const along of [0, 400, 800, 1200, 1600]) await fix(along);
    mocks.send.mockImplementationOnce(() => new Promise(() => {}));
    await fix(1900);
    mocks.send.mockClear();
    await fix(1990);
    expect(navMessages()).toEqual([]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(navMessages().map((m) => [m.m, m.vib])).toEqual([['arrive', 2]]);
  });

  it('is looked for again after arrival, and then told', async () => {
    await navigationSession.start(east('a'), false);
    mocks.status = 'disconnected';
    mocks.connect.mockImplementation(async () => void (mocks.status = 'connected'));
    // The first attempts fail; the link comes back only after the last fix.
    mocks.connect.mockImplementationOnce(async () => {});
    await arrive();
    expect(navMessages()).toEqual([]);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(mocks.connect).toHaveBeenCalledTimes(2);
    expect(navMessages()[0]).toMatchObject({ m: 'arrive', vib: 2 });
  });

  it('hears a heartbeat through a gap without fixes, and nothing extra between fixes', async () => {
    await navigationSession.start(east('a'), false);
    await fix(100);
    mocks.send.mockClear();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(navMessages().length).toBeGreaterThanOrEqual(2);
    mocks.send.mockClear();
    for (let i = 0; i < 8; i++) await fix(100);
    expect(navMessages().length).toBeLessThanOrEqual(1);
  });

  it('does not vibrate late for a turn already passed or a route already found', async () => {
    mocks.autoReroute = false;
    await navigationSession.start(east('a'), false);
    await fix(0);
    mocks.send.mockResolvedValue(false);
    for (let i = 0; i < 3; i++) await fix(50, 300);
    expect(navMessages().at(-1)).toMatchObject({ o: 1, vib: 2 });
    mocks.send.mockResolvedValue(true);
    await fix(60);
    await fix(70);
    expect(navMessages().at(-1)?.vib).toBeUndefined();
  });
});

describe('a trip with the phone locked', () => {
  it('is kept going from the start, with the next turn on the lock screen', async () => {
    const started = navigationSession.start(east('a'), false);
    expect(mocks.keep).toHaveBeenCalledOnce();
    await started;
    await fix(500);
    const { title, text } = mocks.notice.mock.lastCall![0];
    expect(title).toMatch(/1[.,]5 km · /);
    expect(text).toMatch(/\d\d:\d\d$/);
  });

  it('ends completely from the notification', async () => {
    await navigationSession.start(east('a'), false);
    await fix(100);
    mocks.release.mockClear();
    mocks.keep.mock.lastCall![1]();
    expect(mocks.release).toHaveBeenCalled();
    expect(mocks.watchers.size).toBe(0);
    expect(nav().activeRoute).toBeNull();
    expect(messages().at(-1)?.t).toBe('stop');
  });

  it('lets the phone rest a minute after arrival', async () => {
    await navigationSession.start(east('a'), false);
    for (const along of [0, 400, 800, 1200, 1600, 1900, 1995]) await fix(along);
    expect(nav().nav?.status).toBe('arrived');
    mocks.release.mockClear();
    await vi.advanceTimersByTimeAsync(50_000);
    expect(mocks.release).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(11_000);
    expect(mocks.release).toHaveBeenCalledOnce();
    expect(nav().nav?.status).toBe('arrived');
  });
});
