import type { BandNavMessage, BandStopMessage } from '@/navigation-engine';
import type { BandConnection, BandDisplaySettings } from '@/types';

/** Messages the band app sends back: `hello` when it opens, `ack` for each instruction. */
export type BandEvent = { t: 'hello'; v: number } | { t: 'ack'; seq: number };

/**
 * The link to the band. The app talks only to this interface, so the transport (Xiaomi's
 * xms-wearable SDK through Mi Fitness, proven in poc/android) can be swapped or extended.
 */
export interface BandConnectionManager {
  getConnection(): BandConnection;
  /** Called with every status change. Returns an unsubscribe function. */
  subscribe(listener: (connection: BandConnection) => void): () => void;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  /**
   * While on, the link stays closed and `connect` does nothing. For an install, which needs the
   * band for itself: a trip or the band screen must not wake Mi Fitness up meanwhile.
   */
  hold(on: boolean): Promise<void>;
  /** Opens the band app, when the transport can. */
  launchBandApp(): Promise<void>;
  /** Resolves true when the message was handed to the transport. Never throws. */
  sendNavigation(message: BandNavMessage | BandStopMessage): Promise<boolean>;
  /**
   * Applies new display settings. Which fields the band shows is decided on the phone (a hidden
   * field is simply not sent), so there is nothing to transmit: resolves true when connected.
   */
  syncSettings(settings: BandDisplaySettings): Promise<boolean>;
  onBandEvent(listener: (event: BandEvent) => void): () => void;
}
