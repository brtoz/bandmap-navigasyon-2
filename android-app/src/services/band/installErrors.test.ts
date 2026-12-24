import { describe, expect, it } from 'vitest';

import { en } from '@/i18n/en';
import { tr } from '@/i18n/tr';

import { INSTALL_CODES, installError, LOG_CODES, logAge, logError, logTime } from './installErrors';

const tables = { tr, en };

describe('error texts', () => {
  it.each(INSTALL_CODES)('explains the install error %s in both languages', (code) => {
    const { text, action } = installError(code);
    expect(text).not.toBe('installErrOther');
    for (const table of Object.values(tables)) expect(table[text].length).toBeGreaterThan(10);
    expect(tr[text]).not.toBe(en[text]);
    expect(action).toBeTruthy();
  });

  it.each(LOG_CODES)('explains the log error %s in both languages', (code) => {
    const key = logError(code);
    for (const table of Object.values(tables)) expect(table[key].length).toBeGreaterThan(10);
    expect(tr[key]).not.toBe(en[key]);
  });

  it('gives an unknown code the general explanation', () => {
    expect(installError('SOMETHING_NEW').text).toBe('installErrOther');
    expect(installError('toString').text).toBe('installErrOther');
    expect(logError('SOMETHING_NEW')).toBe('installLogIo');
  });

  it('asks for a new log when the key is the problem', () => {
    for (const code of ['NO_KEY', 'WRONG_KEY', 'NOT_BOUND']) expect(installError(code).action).toBe('newLog');
    for (const code of ['WRONG_KEY', 'NOT_BOUND']) {
      expect(tr[installError(code).text]).toContain('yeni bir günlük');
      expect(en[installError(code).text]).toContain('new log');
    }
  });

  it('tells how to free a busy link', () => {
    expect(installError('LINK_BUSY').action).toBe('freeLink');
  });

  // Each of these can make the band lose its key.
  it('never suggests removing the pairing, a reset or "connect new phone"', () => {
    const forbidden = /unpair|unbind|factory|reset|new phone|eşleştirmeyi (kaldır|sil)|sıfırla|yeni telefon|fabrika/i;
    for (const table of Object.values(tables)) {
      for (const [key, text] of Object.entries(table)) {
        if (/^(install|band)/.test(key)) expect(text, key).not.toMatch(forbidden);
      }
    }
  });

  it('uses the same placeholders in both languages', () => {
    const names = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) expect(names(tr[key]), key).toEqual(names(en[key]));
  });
});

describe('age of the log', () => {
  const seen = '2030-01-02 10:00:00.000';
  const at = new Date(2030, 0, 2, 10, 0).getTime();

  it('reads the time of the log as local time', () => {
    expect(logTime(seen)).toBe(at);
    expect(logTime(at)).toBe(at);
    expect(logTime('')).toBeNull();
    expect(logTime(0)).toBeNull();
  });

  it('picks a suitable unit', () => {
    const minute = 60_000;
    expect(logAge(seen, at + minute)).toEqual({ text: 'installAgeNow', n: 0 });
    expect(logAge(seen, at - minute)).toEqual({ text: 'installAgeNow', n: 0 });
    expect(logAge(seen, at + 5 * minute)).toEqual({ text: 'installAgeMinutes', n: 5 });
    expect(logAge(seen, at + 30 * 60 * minute)).toEqual({ text: 'installAgeHours', n: 30 });
    expect(logAge(seen, at + 72 * 60 * minute)).toEqual({ text: 'installAgeDays', n: 3 });
    expect(logAge('garbage', at)).toBeNull();
  });
});
