import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatDuration, lagosTime, marketStatus, type MarketStatus } from '../../../shared/nyse';
import { COLORS, FONTS, SPACE } from '../theme';

export function marketLine(status: MarketStatus): string {
  if (status.open) return `US market: open, closes in ${formatDuration(status.minutesToChange)}`;
  const at = status.nextOpen ? ` (${lagosTime(status.nextOpen)} Lagos)` : '';
  return `US market: closed, opens in ${formatDuration(status.minutesToChange)}${at}`;
}

export function useMarketStatus(): MarketStatus {
  const [status, setStatus] = useState(() => marketStatus());
  useEffect(() => {
    const timer = setInterval(() => setStatus(marketStatus()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return status;
}

/** The shelf-edge strip: market open or closed and when that changes, from the built-in NYSE calendar. */
export function MarketStrip({ status }: { status: MarketStatus }) {
  return (
    <View style={[styles.strip, status.open ? styles.open : styles.closed]} accessibilityRole="text">
      <View style={[styles.dot, { backgroundColor: status.open ? COLORS.aisle : COLORS.tagInk }]} />
      <Text style={styles.text} numberOfLines={1}>
        {marketLine(status)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACE.l, height: 40 },
  open: { backgroundColor: COLORS.aisleSoft },
  closed: { backgroundColor: COLORS.tag },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: SPACE.s },
  text: { fontFamily: FONTS.tagSemi, fontSize: 17, color: COLORS.tagInk, letterSpacing: 0.2 },
});
