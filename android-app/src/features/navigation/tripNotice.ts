import { maneuverText } from '@/components/maneuver';
import { t } from '@/i18n';
import type { TripNotice } from '@/services/trip/TripKeeper';
import type { NavigationState } from '@/types';
import { formatClock, formatDistance } from '@/utils/format';

/** The trip in two lines, for the notification on the lock screen. */
export function tripNotice(nav: NavigationState): TripNotice {
  if (nav.status === 'arrived') return { title: t('arrived'), text: '' };
  const left = [formatDistance(nav.distanceRemaining), nav.eta ? t('tripEta', { time: formatClock(nav.eta) }) : ''].filter(Boolean).join(' · ');
  if (nav.status === 'off_route') return { title: t('tripOffRoute'), text: left };
  if (!nav.nextManeuver) return { title: 'BandMap', text: left };
  const title = `${formatDistance(nav.distanceToManeuver)} · ${maneuverText(nav.nextManeuver)}`;
  return { title, text: [nav.nextStreet, left].filter(Boolean).join(' · ') };
}
