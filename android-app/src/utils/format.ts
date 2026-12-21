import { language } from '@/i18n';

/** Units and number style per language. Always metric. */
const UNITS = {
  tr: { minute: 'dk', hour: 'sa', decimal: ',' },
  en: { minute: 'min', hour: 'h', decimal: '.' },
} as const;

const units = UNITS[language];

/** "120 m", "2,4 km" (Turkish) or "2.4 km" (English), "12 km". */
export function formatDistance(metres: number): string {
  if (metres < 1000) return `${Math.round(metres / 10) * 10} m`;
  const km = metres / 1000;
  return km < 10 ? `${km.toFixed(1).replace('.', units.decimal)} km` : `${Math.round(km)} km`;
}

/** "7 dk", "1 sa 05 dk" (Turkish) or "7 min", "1 h 05 min" (English). */
export function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} ${units.minute}`;
  return `${Math.floor(minutes / 60)} ${units.hour} ${String(minutes % 60).padStart(2, '0')} ${units.minute}`;
}

/** "14:45" in the device's time zone, 24-hour. */
export function formatClock(time: number): string {
  const d = new Date(time);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
