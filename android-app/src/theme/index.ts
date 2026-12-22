/** Dark theme only: the app is used in vehicles and at night, next to an OLED band. */
export const colors = {
  background: '#0B0D10',
  surface: '#16191E',
  surfaceRaised: '#1F242B',
  border: '#2A3038',
  text: '#F2F4F7',
  textMuted: '#9AA3AF',
  /** BandMap's green: buttons, selections, the logo, the maneuver card, the app icon, the band. */
  accent: '#0B8043',
  maneuver: '#0B8043',
  /** The "then" tab under the maneuver card. */
  maneuverDark: '#075A2F',
  accentText: '#FFFFFF',
  success: '#3DDC84',
  warning: '#FFB020',
  danger: '#FF5A5A',
  route: '#3D8BFF',
  /** Edge of the route, and of the white turn arrow on it. */
  routeEdge: '#0D3F8F',
  routeAlt: '#5B6675',
} as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 14, lg: 22, pill: 999 } as const;
