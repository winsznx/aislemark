import { useMemo, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import { COLORS, FONTS, SPACE, usd } from '../theme';

const HEIGHT = 150;

export function PriceChart({ points, series, reference }: { points: Array<[number, number]>; series: string; reference: number | null }) {
  const [width, setWidth] = useState(0);
  const geometry = useMemo(() => {
    if (points.length < 2 || width === 0) return null;
    const values = points.map((p) => p[1]);
    const all = reference ? [...values, reference] : values;
    const min = Math.min(...all);
    const max = Math.max(...all);
    const span = max - min || 1;
    const t0 = points[0]![0];
    const t1 = points[points.length - 1]![0];
    const x = (t: number) => ((t - t0) / (t1 - t0 || 1)) * width;
    const y = (v: number) => HEIGHT - 8 - ((v - min) / span) * (HEIGHT - 16);
    const d = points.map(([t, v], i) => `${i === 0 ? 'M' : 'L'}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const first = values[0]!;
    const last = values[values.length - 1]!;
    return { d, min, max, refY: reference ? y(reference) : null, changePct: (last / first - 1) * 100, up: last >= first };
  }, [points, width, reference]);

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.floor(e.nativeEvent.layout.width));

  return (
    <View>
      <View style={styles.headRow}>
        <Text style={styles.title}>30 days</Text>
        {geometry ? (
          <Text style={[styles.change, { color: geometry.up ? COLORS.aisle : COLORS.markup }]}>
            {geometry.changePct >= 0 ? '+' : ''}
            {geometry.changePct.toFixed(1)}%
          </Text>
        ) : null}
      </View>
      <View style={styles.plot} onLayout={onLayout} accessibilityLabel={`30 day price chart, ${series}`}>
        {geometry ? (
          <Svg width={width} height={HEIGHT}>
            {geometry.refY !== null ? (
              <Line x1={0} x2={width} y1={geometry.refY} y2={geometry.refY} stroke={COLORS.inkSoft} strokeDasharray="4 4" strokeWidth={1} />
            ) : null}
            <Path d={geometry.d} stroke={geometry.up ? COLORS.aisle : COLORS.markup} strokeWidth={2} fill="none" />
          </Svg>
        ) : (
          <Text style={styles.empty}>{points.length < 2 ? 'No price history yet' : ' '}</Text>
        )}
      </View>
      {geometry ? (
        <Text style={styles.legend}>
          {series}, {usd(geometry.min)} to {usd(geometry.max)}
          {reference ? '. Dashed line: real share now' : ''}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  title: { fontFamily: FONTS.tag, fontSize: 22, color: COLORS.ink },
  change: { fontFamily: FONTS.tag, fontSize: 20 },
  plot: { height: HEIGHT, marginTop: SPACE.s, justifyContent: 'center' },
  empty: { fontFamily: FONTS.body, fontSize: 14, color: COLORS.inkSoft, textAlign: 'center' },
  legend: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.inkSoft, marginTop: SPACE.xs },
});
