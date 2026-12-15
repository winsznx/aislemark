import { Platform } from 'react-native';

/** Supermarket shelf: cool shelf white, ink, the yellow shelf-edge tag, aisle green, markup red. */
export const COLORS = {
  shelf: '#F2F5F3',
  paper: '#FFFFFF',
  ink: '#1B2420',
  inkSoft: '#56625C',
  rule: '#D5DDD8',
  tag: '#FFD23F',
  tagInk: '#2A2207',
  aisle: '#0E7A4D',
  aisleSoft: '#DCEFE5',
  markup: '#C8322B',
  markupSoft: '#F8E1DF',
  receipt: '#FBFBF8',
  camera: '#0D1210',
} as const;

export const FONTS = {
  tag: 'BarlowCondensed-Bold',
  tagSemi: 'BarlowCondensed-SemiBold',
  body: 'Barlow-Regular',
  bodyMedium: 'Barlow-Medium',
  bodySemi: 'Barlow-SemiBold',
  mono: Platform.select({ android: 'monospace', default: 'Courier' }),
} as const;

export const SPACE = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32 } as const;

export { compactUsd, naira, pct, usd } from './lib/format';

/** A premium's colour: green when fair (under 0.5% above), red when well above. */
export function premiumColor(premiumPct: number): string {
  if (premiumPct <= 0.5) return COLORS.aisle;
  if (premiumPct <= 2) return COLORS.ink;
  return COLORS.markup;
}
