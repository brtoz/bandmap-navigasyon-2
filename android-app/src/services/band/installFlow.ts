import { createStore } from 'zustand/vanilla';

import { installError } from './installErrors';

export interface LogBand {
  /** What `installBandApp` is called with. */
  index: number;
  deviceId: string;
  name: string;
  /** Last two bytes of the Bluetooth address, as printed on the band. */
  tail: string;
  lastSeen: string | number;
  /** The band was paired again within the log; its newest key is used. */
  repaired: boolean;
  /** Whether the phone's paired list has it; null when that cannot be read yet. */
  bonded: boolean | null;
}

export interface LogResult {
  /** 'ok', 'choose', 'cancelled' or an error code. */
  status: string;
  bands: LogBand[];
  models?: string[];
}

export type InstallStep = 'connecting' | 'authenticating' | 'checking' | 'sending' | 'installing';
export const INSTALL_STEPS: InstallStep[] = ['connecting', 'authenticating', 'checking', 'sending', 'installing'];

export interface InstallProgress {
  step: InstallStep;
  progress: number;
}

/** What the flow needs from the phone; replaced by a fake in tests. */
export interface InstallDeps {
  pickLog(): Promise<LogResult>;
  installBandApp(index: number): Promise<{ versionCode: number; alreadyInstalled: boolean }>;
  cancelInstall(): Promise<unknown>;
  forgetKey(): void;
  report(): string;
  onProgress(listener: (progress: InstallProgress) => void): () => void;
  /** Asks for the Bluetooth permission; false when refused. */
  allowBluetooth(): Promise<boolean>;
  /**
   * Closes the message link through Mi Fitness and keeps it closed until called with false, so that
   * BandMap itself does not wake Mi Fitness up.
   */
  holdLink(on: boolean): Promise<void>;
  /** Whether BandMap should leave the band alone when it starts, also after a restart of the phone. */
  leaveLinkFree(on: boolean): void;
  keepAwake(on: boolean): void;
  saveDeviceId(id: string): void;
  saveInstalled(versionCode: number): void;
}

export interface InstallState {
  phase: 'idle' | 'picking' | 'ready' | 'installing' | 'done';
  bands: LogBand[];
  /** When the log was read, to tell how old it is. */
  readAt: number;
  /** `index` of the band to install on. */
  selected: number | null;
  logError: string | null;
  /** Models found in a log without a Band 11. */
  models: string[];
  step: InstallStep | null;
  progress: number;
  cancelling: boolean;
  installError: string | null;
  /** Technical report of the last attempt; empty when it never reached the native side. */
  report: string;
  alreadyInstalled: boolean;
}

const INITIAL: InstallState = {
  phase: 'idle', bands: [], readAt: 0, selected: null, logError: null, models: [], step: null, progress: 0,
  cancelling: false, installError: null, report: '', alreadyInstalled: false,
};

/** How long a cancelled install may take to end before the screen stops waiting for it. */
const CANCEL_WAIT_MS = 10_000;

/**
 * Log file -> band -> install. Kept outside the screen, so that an install goes on and stays
 * visible when the user leaves the screen and comes back. The key itself never gets here.
 */
export function createInstallFlow(deps: InstallDeps) {
  const store = createStore<InstallState>(() => INITIAL);
  const { getState: get, setState: set } = store;
  /** Number of the current pick or install; answers to earlier ones are ignored. */
  let run = 0;
  let open = false;

  function dropKey(): void {
    deps.forgetKey();
    set({ bands: [], selected: null });
  }

  function select(index: number): void {
    const band = get().bands.find((b) => b.index === index);
    if (!band || get().phase === 'installing') return;
    set({ selected: index, installError: null });
    if (band.deviceId) deps.saveDeviceId(band.deviceId);
  }

  async function pick(): Promise<void> {
    const before = get().phase;
    if (before === 'picking' || before === 'installing') return;
    const id = ++run;
    set({ phase: 'picking', logError: null });
    let result: LogResult;
    try {
      result = await deps.pickLog();
    } catch (e) {
      result = { status: codeOf(e), bands: [] };
    }
    if (id !== run) {
      // The user left meanwhile: do not leave the key of an unused log in memory.
      if (get().phase === 'idle') deps.forgetKey();
      return;
    }
    if (result.status === 'cancelled') {
      set({ phase: before });
      return;
    }
    const usable = (result.status === 'ok' || result.status === 'choose') && result.bands.length > 0;
    if (!usable) {
      dropKey();
      const code = result.status === 'ok' || result.status === 'choose' ? 'NO_KEY' : result.status;
      set({ phase: 'idle', logError: code, models: result.models ?? [], installError: null });
      return;
    }
    set({ ...INITIAL, phase: 'ready', bands: result.bands, readAt: Date.now() });
    const paired = result.bands.filter((b) => b.bonded);
    if (result.bands.length === 1) select(result.bands[0].index);
    else if (paired.length === 1) select(paired[0].index);
  }

  function release(): void {
    deps.keepAwake(false);
    void deps.holdLink(false);
  }

  function fail(code: string, report: string): void {
    set({ phase: 'ready', step: null, cancelling: false, installError: code, report });
    const { action } = installError(code);
    // The user is now told to stop Mi Fitness or restart the phone. Connecting at the next start
    // would wake Mi Fitness up and undo that.
    if (action === 'freeLink') deps.leaveLinkFree(true);
    // Trying the same key again cannot work, and off screen nobody is left to use it.
    if (action === 'newLog' || !open) {
      dropKey();
      set({ phase: 'idle' });
    }
  }

  async function install(): Promise<void> {
    const { selected, phase } = get();
    if (selected === null || phase !== 'ready') return;
    const id = ++run;
    set({ phase: 'installing', step: null, progress: 0, cancelling: false, installError: null, report: '' });
    deps.keepAwake(true);
    let reached = false;
    const stopProgress = deps.onProgress(({ step, progress }) => {
      if (id === run) set({ step, progress: Math.min(1, Math.max(0, progress || 0)) });
    });
    try {
      if (!(await deps.allowBluetooth())) throw { code: 'BT_PERMISSION' };
      // The question can stay open for long. Once the wait for a cancelled install is over, nobody
      // would release the link again.
      if (id !== run) return;
      if (get().cancelling) throw { code: 'CANCELLED' };
      await deps.holdLink(true);
      if (id !== run) return;
      if (get().cancelling) throw { code: 'CANCELLED' };
      reached = true;
      const { versionCode, alreadyInstalled } = await deps.installBandApp(selected);
      deps.saveInstalled(versionCode);
      deps.leaveLinkFree(false);
      if (id !== run) return;
      const report = deps.report();
      dropKey();
      set({ phase: 'done', step: null, cancelling: false, alreadyInstalled, report });
    } catch (e) {
      if (id === run) fail(codeOf(e), reached ? deps.report() : '');
    } finally {
      stopProgress();
      if (id === run) release();
    }
  }

  async function cancel(): Promise<void> {
    if (get().phase !== 'installing' || get().cancelling) return;
    const id = run;
    set({ cancelling: true });
    await deps.cancelInstall().catch(() => undefined);
    // The install normally ends by itself with CANCELLED; the screen must not hang if it does not.
    setTimeout(() => {
      if (id !== run || get().phase !== 'installing') return;
      run += 1;
      release();
      fail('CANCELLED', deps.report());
    }, CANCEL_WAIT_MS);
  }

  /** The screen was opened. */
  function enter(): void {
    open = true;
  }

  /** The screen was closed: an install goes on, anything else is dropped together with the key. */
  function leave(): void {
    open = false;
    if (get().phase === 'installing') return;
    run += 1;
    reset();
  }

  function reset(): void {
    if (get().phase === 'installing') return;
    deps.forgetKey();
    set(INITIAL);
  }

  return { store, pick, select, install, cancel, enter, leave, reset };
}

function codeOf(e: unknown): string {
  return (e as { code?: string } | null)?.code ?? 'UNKNOWN';
}
