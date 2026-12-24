import type { StringKey } from '@/i18n';

/** Codes `installBandApp` rejects with. */
export const INSTALL_CODES = [
  'NO_KEY', 'NO_ASSET', 'BT_OFF', 'BT_PERMISSION', 'NOT_BONDED', 'LINK_BUSY', 'LINK_LOST', 'NO_ANSWER', 'WRONG_KEY', 'NOT_BOUND',
  'AUTH_FAILED', 'BAND_BUSY', 'LOW_BATTERY', 'LOW_STORAGE', 'DOWNGRADE', 'TOO_MANY_APPS', 'REFUSED', 'VERIFY_FAILED',
  'INSTALL_FAILED', 'TIMEOUT', 'CANCELLED',
] as const;
export type InstallCode = (typeof INSTALL_CODES)[number];

/** Codes `pickMiFitnessLog` resolves with when the file holds no usable band. */
export const LOG_CODES = [
  'NOT_ZIP', 'NOT_MIFIT_LOG', 'UNREADABLE', 'NO_KEY', 'UNBOUND', 'NO_BAND11', 'OTHER_BAND', 'TOO_LARGE', 'IO', 'CANCELLED',
] as const;
export type LogCode = (typeof LOG_CODES)[number];

/**
 * What the screen offers besides the explanation:
 * retry: the same install again; freeLink: how to make Mi Fitness let go of the band, then retry;
 * newLog: only another log helps, so the key in memory is dropped; permission: this app's system
 * settings; download: the releases page; none: nothing to do.
 */
export type InstallAction = 'retry' | 'freeLink' | 'newLog' | 'permission' | 'download' | 'none';

export interface InstallError {
  text: StringKey;
  action: InstallAction;
}

export const INSTALL_ERRORS: Record<InstallCode, InstallError> = {
  NO_KEY: { text: 'installErrNoKey', action: 'newLog' },
  NO_ASSET: { text: 'installErrNoAsset', action: 'download' },
  BT_OFF: { text: 'installErrBtOff', action: 'retry' },
  BT_PERMISSION: { text: 'installErrBtPermission', action: 'permission' },
  NOT_BONDED: { text: 'installErrNotBonded', action: 'retry' },
  LINK_BUSY: { text: 'installErrLinkBusy', action: 'freeLink' },
  // Usually Mi Fitness taking the link back, so the remedy is the same as for a busy link.
  LINK_LOST: { text: 'installErrLinkLost', action: 'freeLink' },
  NO_ANSWER: { text: 'installErrNoAnswer', action: 'retry' },
  WRONG_KEY: { text: 'installErrWrongKey', action: 'newLog' },
  NOT_BOUND: { text: 'installErrNotBound', action: 'newLog' },
  AUTH_FAILED: { text: 'installErrAuth', action: 'retry' },
  BAND_BUSY: { text: 'installErrBandBusy', action: 'retry' },
  LOW_BATTERY: { text: 'installErrBattery', action: 'retry' },
  LOW_STORAGE: { text: 'installErrStorage', action: 'retry' },
  DOWNGRADE: { text: 'installErrDowngrade', action: 'none' },
  TOO_MANY_APPS: { text: 'installErrTooMany', action: 'retry' },
  REFUSED: { text: 'installErrRefused', action: 'retry' },
  VERIFY_FAILED: { text: 'installErrVerify', action: 'download' },
  INSTALL_FAILED: { text: 'installErrFailed', action: 'retry' },
  TIMEOUT: { text: 'installErrTimeout', action: 'retry' },
  CANCELLED: { text: 'installErrCancelled', action: 'retry' },
};

export const LOG_ERRORS: Record<LogCode, StringKey> = {
  NOT_ZIP: 'installLogNotZip',
  NOT_MIFIT_LOG: 'installLogOtherFile',
  UNREADABLE: 'installLogUnreadable',
  NO_KEY: 'installLogNoKey',
  UNBOUND: 'installLogUnbound',
  NO_BAND11: 'installLogOtherModel',
  OTHER_BAND: 'installLogOtherBand',
  TOO_LARGE: 'installLogTooLarge',
  IO: 'installLogIo',
  CANCELLED: 'installLogIo',
};

/** The explanation for a code; a code this version does not know gets the general one. */
export function installError(code: string): InstallError {
  return Object.hasOwn(INSTALL_ERRORS, code) ? INSTALL_ERRORS[code as InstallCode] : { text: 'installErrOther', action: 'retry' };
}

export function logError(code: string): StringKey {
  return Object.hasOwn(LOG_ERRORS, code) ? LOG_ERRORS[code as LogCode] : 'installLogIo';
}

/**
 * Milliseconds for the time a band was last seen in the log. The log writes local time without a
 * zone ("2030-01-02 10:00:00.000"); a number is taken as milliseconds.
 */
export function logTime(lastSeen: string | number): number | null {
  if (typeof lastSeen === 'number') return Number.isFinite(lastSeen) && lastSeen > 0 ? lastSeen : null;
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(lastSeen);
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number);
  return new Date(year, month - 1, day, hour, minute).getTime();
}

/** How old that is, as a string and its number. */
export function logAge(lastSeen: string | number, now: number): { text: StringKey; n: number } | null {
  const time = logTime(lastSeen);
  if (time === null) return null;
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 2) return { text: 'installAgeNow', n: 0 };
  if (minutes < 60) return { text: 'installAgeMinutes', n: minutes };
  if (minutes < 48 * 60) return { text: 'installAgeHours', n: Math.floor(minutes / 60) };
  return { text: 'installAgeDays', n: Math.floor(minutes / (24 * 60)) };
}
