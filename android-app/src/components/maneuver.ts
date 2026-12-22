import { t } from '@/i18n';
import type { Maneuver, ManeuverType } from '@/types';

import type { IconName } from './ui';

const ICONS: Record<ManeuverType, IconName> = {
  depart: 'arrow-up',
  straight: 'arrow-up',
  turn_left: 'arrow-left-top',
  turn_right: 'arrow-right-top',
  slight_left: 'arrow-top-left',
  slight_right: 'arrow-top-right',
  sharp_left: 'arrow-left-top',
  sharp_right: 'arrow-right-top',
  uturn: 'arrow-u-left-top',
  roundabout: 'rotate-left',
  arrive: 'map-marker-check',
};

export function maneuverIcon(type: ManeuverType): IconName {
  return ICONS[type];
}

export function maneuverText(maneuver: Maneuver): string {
  if (maneuver.type === 'roundabout' && maneuver.exit !== undefined) {
    return t('maneuver_roundabout_exit', { n: maneuver.exit });
  }
  return t(`maneuver_${maneuver.type}`);
}
