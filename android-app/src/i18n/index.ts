import { en } from './en';
import { tr } from './tr';

export type Strings = typeof en;
export type StringKey = keyof Strings;

function deviceLanguage(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale.slice(0, 2).toLowerCase();
  } catch {
    return 'tr';
  }
}

/** The language in use: Turkish, except on a device set to English. */
export const language: 'tr' | 'en' = deviceLanguage() === 'en' ? 'en' : 'tr';

const table: Strings = language === 'tr' ? tr : en;

/** Returns the string for the device language, with {name} placeholders filled in. */
export function t(key: StringKey, values?: Record<string, string | number>): string {
  let text: string = table[key];
  if (values) for (const [k, v] of Object.entries(values)) text = text.replace(`{${k}}`, String(v));
  return text;
}
