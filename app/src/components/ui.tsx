import type { ReactNode } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ATTRIBUTION } from '../lib/config';
import { useNav } from '../nav';
import { COLORS, FONTS, SPACE } from '../theme';

export function Screen({ title, children, right, scrollable = true }: { title: string; children: ReactNode; right?: ReactNode; scrollable?: boolean }) {
  const insets = useSafeAreaInsets();
  const nav = useNav();
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        {nav.depth > 1 ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={nav.back} hitSlop={12} style={styles.back}>
            <Text style={styles.backGlyph}>‹</Text>
          </Pressable>
        ) : (
          <View style={styles.back} />
        )}
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <View style={styles.right}>{right}</View>
      </View>
      <View style={[styles.body, !scrollable && { paddingBottom: insets.bottom }]}>{children}</View>
    </View>
  );
}

export function Attribution({ style, detail }: { style?: StyleProp<ViewStyle>; detail?: string }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => Linking.openURL('https://www.coingecko.com/en/api')}
      style={[styles.attribution, style]}
    >
      <Text style={styles.attributionText}>
        {ATTRIBUTION}
        {detail ? ` · ${detail}` : ''}
      </Text>
    </Pressable>
  );
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
  busy,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'quiet';
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const inactive = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' && styles.buttonPrimary,
        kind === 'secondary' && styles.buttonSecondary,
        kind === 'quiet' && styles.buttonQuiet,
        pressed && !inactive && { opacity: 0.85 },
        inactive && { opacity: 0.45 },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={kind === 'primary' ? COLORS.paper : COLORS.ink} />
      ) : (
        <Text style={[styles.buttonLabel, kind === 'primary' && { color: COLORS.paper }]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <View style={styles.state}>
      <ActivityIndicator color={COLORS.ink} size="large" />
      <Text style={styles.stateText}>{label}</Text>
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.state}>
      <Text style={styles.stateTitle}>That didn't load</Text>
      <Text style={styles.stateText}>{message}</Text>
      {onRetry ? <Button label="Try again" kind="secondary" onPress={onRetry} style={{ marginTop: SPACE.l, alignSelf: 'stretch' }} /> : null}
    </View>
  );
}

export function Note({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'warn' | 'good' }) {
  return (
    <View style={[styles.note, tone === 'warn' && styles.noteWarn, tone === 'good' && styles.noteGood]}>
      <Text style={styles.noteText}>{children}</Text>
    </View>
  );
}

export function Link({ label, url }: { label: string; url: string }) {
  return (
    <Text accessibilityRole="link" style={styles.link} onPress={() => Linking.openURL(url)}>
      {label}
    </Text>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.shelf },
  header: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACE.s },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  backGlyph: { fontSize: 34, lineHeight: 38, color: COLORS.ink, fontFamily: FONTS.body },
  title: { flex: 1, fontFamily: FONTS.tag, fontSize: 22, color: COLORS.ink, letterSpacing: 0.2 },
  right: { minWidth: 44, alignItems: 'flex-end', paddingRight: SPACE.s },
  body: { flex: 1 },
  attribution: { paddingVertical: SPACE.s },
  attributionText: { fontFamily: FONTS.bodyMedium, fontSize: 12, color: COLORS.inkSoft },
  button: { height: 54, borderRadius: 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACE.l },
  buttonPrimary: { backgroundColor: COLORS.ink },
  buttonSecondary: { backgroundColor: COLORS.paper, borderWidth: 1.5, borderColor: COLORS.ink },
  buttonQuiet: { backgroundColor: 'transparent' },
  buttonLabel: { fontFamily: FONTS.bodySemi, fontSize: 17, color: COLORS.ink },
  state: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACE.xxl },
  stateTitle: { fontFamily: FONTS.tag, fontSize: 26, color: COLORS.ink, marginBottom: SPACE.s },
  stateText: { fontFamily: FONTS.body, fontSize: 16, lineHeight: 23, color: COLORS.inkSoft, textAlign: 'center', marginTop: SPACE.m },
  note: { backgroundColor: COLORS.paper, borderLeftWidth: 3, borderLeftColor: COLORS.rule, padding: SPACE.m, borderRadius: 2 },
  noteWarn: { borderLeftColor: COLORS.markup, backgroundColor: COLORS.markupSoft },
  noteGood: { borderLeftColor: COLORS.aisle, backgroundColor: COLORS.aisleSoft },
  noteText: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 20, color: COLORS.ink },
  link: { fontFamily: FONTS.bodyMedium, fontSize: 14, color: COLORS.aisle, textDecorationLine: 'underline' },
});
