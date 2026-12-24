import { requireOptionalNativeModule } from 'expo';

import { t, type StringKey } from '@/i18n';
import type { BandNavMessage, BandStopMessage } from '@/navigation-engine';
import type { BandConnection } from '@/types';

import { TimeoutError, withTimeout } from '../timeout';
import type { BandConnectionManager, BandEvent } from './BandConnectionManager';

interface Subscription {
  remove(): void;
}

/** The Kotlin module in modules/band-link. */
interface BandLinkNative {
  isCompanionInstalled(): boolean;
  connect(manualDeviceId: string | null): Promise<{ id: string; name: string; appInstalled: boolean; companion: string | null; listed: boolean }>;
  launchBandApp(): Promise<boolean>;
  send(text: string): Promise<boolean>;
  disconnect(): Promise<boolean>;
  addListener(event: 'onBandMessage', listener: (e: { data: string }) => void): Subscription;
  addListener(event: 'onServiceState', listener: (e: { connected: boolean }) => void): Subscription;
}

/** Reasons the native side rejects with, mapped to the message the user is shown. */
const DETAIL: Record<string, StringKey> = {
  NO_COMPANION: 'bandErrNoCompanion',
  NO_BAND: 'bandErrNoBand',
  NODES_FAILED: 'bandErrNodes',
  PERMISSION_DENIED: 'bandErrPermission',
  LAUNCH_FAILED: 'bandErrLaunch',
  SEND_FAILED: 'bandErrSend',
  APP_CHECK_FAILED: 'bandErrAppCheck',
};

/**
 * What went wrong, for the band screen: the plain explanation plus the native error itself, so a
 * failure on a real device can be diagnosed from what the user sees.
 */
function describe(e: unknown): string {
  const code = (e as { code?: string }).code ?? '';
  const message = (e as Error).message ?? String(e);
  const key = DETAIL[code];
  const raw = code ? `${code}: ${message}` : message;
  return key ? `${t(key)} [${raw}]` : raw;
}

/** After this many failed sends in a row the link is treated as lost. */
const MAX_FAILED_SENDS = 3;
/** Long, because the user may be answering Mi Fitness's permission prompt during this time. */
const CONNECT_TIMEOUT_MS = 60_000;
/** For the calls that need no answer from the user. */
const CALL_TIMEOUT_MS = 5000;

/**
 * The SDK has no deadlines: a call never answers when Mi Fitness is frozen, or killed while it is
 * pending. Waiting forever would block every later attempt.
 */
async function answered<T>(ms: number, call: () => Promise<T>): Promise<T> {
  try {
    return await withTimeout(ms, undefined, call);
  } catch (e) {
    throw e instanceof TimeoutError ? Object.assign(e, { code: 'NODES_FAILED' }) : e;
  }
}

/**
 * Band link through Xiaomi's xms-wearable SDK and Mi Fitness. Mi Fitness owns the Bluetooth
 * connection; this class only tracks whether messages can currently be handed to it.
 */
export class XmsBandConnection implements BandConnectionManager {
  private connection: BandConnection = { status: 'disconnected', device: null };
  private listeners = new Set<(connection: BandConnection) => void>();
  private eventListeners = new Set<(event: BandEvent) => void>();
  private subscriptions: Subscription[] = [];
  private failedSends = 0;
  private connecting: Promise<void> | null = null;
  /** Number of the latest connection attempt; an answer to an earlier one is ignored. */
  private attempt = 0;
  private held = false;

  constructor(
    private native: BandLinkNative,
    /** Device id the user typed in, for a band Mi Fitness does not list; empty when unused. */
    private manualDeviceId: () => string,
  ) {}

  getConnection(): BandConnection {
    return this.connection;
  }

  subscribe(listener: (connection: BandConnection) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onBandEvent(listener: (event: BandEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  async hold(on: boolean): Promise<void> {
    this.held = on;
    if (on) await this.disconnect();
  }

  connect(): Promise<void> {
    if (this.held) return Promise.resolve();
    // Two callers asking at once share one attempt.
    if (this.connecting) return this.connecting;
    const attempt = ++this.attempt;
    this.connecting = this.doConnect(attempt).finally(() => {
      if (attempt === this.attempt) this.connecting = null;
    });
    return this.connecting;
  }

  private async doConnect(attempt: number): Promise<void> {
    this.set({ status: 'connecting', device: this.connection.device });
    this.attach();
    try {
      const band = await answered(CONNECT_TIMEOUT_MS, () => this.native.connect(this.manualDeviceId().trim() || null));
      if (attempt !== this.attempt) return;
      this.failedSends = 0;
      const device = { id: band.id, name: band.name };
      const via = [band.companion ? `via ${band.companion}` : '', band.listed ? '' : t('bandViaDeviceId')].filter(Boolean).join(', ') || undefined;
      this.set(
        band.appInstalled
          ? { status: 'connected', device, detail: via }
          : { status: 'app_missing', device, detail: `${t('bandInstallApp')}${via ? ` (${via})` : ''}` },
      );
    } catch (e) {
      if (attempt !== this.attempt) return;
      const code = (e as { code?: string }).code ?? '';
      this.set({
        status: code === 'NO_BAND' || code === 'NO_COMPANION' ? 'disconnected' : 'error',
        device: null,
        detail: describe(e),
      });
    }
  }

  async disconnect(): Promise<void> {
    const attempt = ++this.attempt;
    this.connecting = null;
    this.detach();
    await answered(CALL_TIMEOUT_MS, () => this.native.disconnect()).catch(() => false);
    if (attempt !== this.attempt) return;
    this.set({ status: 'disconnected', device: null });
  }

  async launchBandApp(): Promise<void> {
    try {
      await this.native.launchBandApp();
    } catch (e) {
      this.set({ ...this.connection, detail: describe(e) });
    }
  }

  async sendNavigation(message: BandNavMessage | BandStopMessage): Promise<boolean> {
    if (this.connection.status !== 'connected') return false;
    const attempt = this.attempt;
    try {
      await answered(CALL_TIMEOUT_MS, () => this.native.send(JSON.stringify(message)));
      if (attempt === this.attempt) this.failedSends = 0;
      return true;
    } catch (e) {
      // The link has been set up anew since: its state is not this message's business.
      if (attempt !== this.attempt) return false;
      this.failedSends += 1;
      if (this.failedSends >= MAX_FAILED_SENDS && this.connection.status === 'connected') {
        this.set({ status: 'disconnected', device: this.connection.device, detail: describe(e) });
      } else {
        this.set({ ...this.connection, detail: describe(e) });
      }
      return false;
    }
  }

  async syncSettings(): Promise<boolean> {
    return this.connection.status === 'connected';
  }

  private attach(): void {
    if (this.subscriptions.length > 0) return;
    this.subscriptions.push(
      this.native.addListener('onBandMessage', ({ data }) => {
        let event: BandEvent;
        try {
          event = JSON.parse(data) as BandEvent;
        } catch {
          return;
        }
        // Any message from the band proves the link works in both directions.
        this.failedSends = 0;
        for (const listener of this.eventListeners) listener(event);
      }),
      this.native.addListener('onServiceState', ({ connected }) => {
        // Mi Fitness restarted or was killed: the link has to be set up again.
        if (!connected && this.connection.status === 'connected') {
          this.set({ status: 'disconnected', device: this.connection.device, detail: t('bandErrStopped') });
        }
      }),
    );
  }

  private detach(): void {
    for (const s of this.subscriptions) s.remove();
    this.subscriptions = [];
  }

  private set(connection: BandConnection): void {
    this.connection = connection;
    for (const listener of this.listeners) listener(connection);
  }
}

/** The native link when this build has it (Android), otherwise null. */
export function createXmsBand(manualDeviceId: () => string): XmsBandConnection | null {
  const native = requireOptionalNativeModule<BandLinkNative>('BandLink');
  return native ? new XmsBandConnection(native, manualDeviceId) : null;
}
