import type { BandConnection } from '@/types';

import type { BandConnectionManager } from './BandConnectionManager';

/**
 * Used where the native Mi Fitness transport does not exist (the browser build). It reports the
 * link as unsupported and sends nothing; it does not pretend to be connected.
 */
export class UnavailableBand implements BandConnectionManager {
  private connection: BandConnection = { status: 'unsupported', device: null, detail: 'The band link needs the Android app' };

  getConnection() {
    return this.connection;
  }
  subscribe() {
    return () => {};
  }
  async connect() {}
  async disconnect() {}
  async hold() {}
  async launchBandApp() {}
  async sendNavigation() {
    return false;
  }
  async syncSettings() {
    return false;
  }
  onBandEvent() {
    return () => {};
  }
}
