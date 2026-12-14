import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MarketStrip, useMarketStatus } from '../components/MarketStrip';
import { readAisle } from '../lib/storage';
import { useNav } from '../nav';
import { COLORS, FONTS, SPACE } from '../theme';

const BARCODE_TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e'] as const;
const RESCAN_MS = 2500;

export function ScanScreen() {
  const insets = useSafeAreaInsets();
  const nav = useNav();
  const market = useMarketStatus();
  const [permission, requestPermission] = useCameraPermissions();
  const [query, setQuery] = useState('');
  const [torch, setTorch] = useState(false);
  const [aisleCount, setAisleCount] = useState<number | null>(null);
  const lastScan = useRef<{ code: string; at: number } | null>(null);
  const isTop = nav.route.name === 'scan';

  useEffect(() => {
    if (!isTop) return;
    readAisle().then((items) => setAisleCount(items.length), () => setAisleCount(null));
  }, [isTop]);

  const onScanned = useCallback(
    (result: BarcodeScanningResult) => {
      const code = result.data.replace(/\D/g, '');
      if (code.length < 8) return;
      const now = Date.now();
      if (lastScan.current && lastScan.current.code === code && now - lastScan.current.at < RESCAN_MS) return;
      lastScan.current = { code, at: now };
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      nav.push({ name: 'who', barcode: code, query: null });
    },
    [nav],
  );

  const search = () => {
    const q = query.trim();
    if (q.length < 2) return;
    nav.push({ name: 'who', barcode: null, query: q });
  };

  const cameraReady = permission?.granted === true;

  return (
    <View style={styles.root}>
      <View style={{ paddingTop: insets.top, backgroundColor: market.open ? COLORS.aisleSoft : COLORS.tag }}>
        <MarketStrip status={market} />
      </View>

      <View style={styles.viewfinder}>
        {cameraReady ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            active={isTop}
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: [...BARCODE_TYPES] }}
            onBarcodeScanned={isTop ? onScanned : undefined}
          />
        ) : null}
        <View style={styles.overlay} pointerEvents="box-none">
          <Text style={styles.pitch}>Scan what's in your hand.{'\n'}See who makes it. Buy $5 of their stock, tokenized.</Text>
          {cameraReady ? (
            <View style={styles.reticle} accessibilityLabel="Barcode frame">
              <View style={[styles.corner, styles.tl]} />
              <View style={[styles.corner, styles.tr]} />
              <View style={[styles.corner, styles.bl]} />
              <View style={[styles.corner, styles.br]} />
              <View style={styles.scanLine} />
            </View>
          ) : (
            <View style={styles.permission}>
              {permission === null ? null : permission.canAskAgain ? (
                <>
                  <Text style={styles.permissionText}>Aislemark reads barcodes with your camera. Nothing is recorded.</Text>
                  <Pressable accessibilityRole="button" style={styles.permissionButton} onPress={requestPermission}>
                    <Text style={styles.permissionButtonText}>Turn on the camera</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={styles.permissionText}>Camera access is off for Aislemark. Turn it on in Settings, or type a brand below.</Text>
                  <Pressable accessibilityRole="button" style={styles.permissionButton} onPress={() => Linking.openSettings()}>
                    <Text style={styles.permissionButtonText}>Open Settings</Text>
                  </Pressable>
                </>
              )}
            </View>
          )}
          {cameraReady ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={torch ? 'Turn torch off' : 'Turn torch on'}
              onPress={() => setTorch((t) => !t)}
              style={styles.torch}
            >
              <Text style={styles.torchText}>{torch ? 'Torch off' : 'Torch on'}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <View style={[styles.panel, { paddingBottom: insets.bottom + SPACE.m }]}>
        <View style={styles.searchRow}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={search}
            placeholder="No product in hand? Type a brand: Milo, Pepsi, Oral-B"
            placeholderTextColor={COLORS.inkSoft}
            returnKeyType="search"
            autoCorrect={false}
            style={styles.input}
            accessibilityLabel="Search a brand or company"
          />
          <Pressable accessibilityRole="button" onPress={search} style={styles.go} disabled={query.trim().length < 2}>
            <Text style={styles.goText}>Find</Text>
          </Pressable>
        </View>
        <View style={styles.footer}>
          <Pressable accessibilityRole="button" onPress={() => nav.push({ name: 'aisle' })} style={styles.footerItem}>
            <Text style={styles.footerLabel}>My aisle{aisleCount ? ` (${aisleCount})` : ''}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => nav.push({ name: 'wallet-check' })} style={styles.footerItem}>
            <Text style={[styles.footerLabel, { textAlign: 'right' }]}>Test wallet on devnet</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const CORNER = 34;
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.camera },
  viewfinder: { flex: 1, overflow: 'hidden' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: SPACE.xl },
  pitch: {
    position: 'absolute',
    top: SPACE.xl,
    left: SPACE.xl,
    right: SPACE.xl,
    fontFamily: FONTS.tag,
    fontSize: 30,
    lineHeight: 33,
    color: COLORS.paper,
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowRadius: 6,
  },
  reticle: { width: '84%', aspectRatio: 1.7, marginTop: SPACE.xxl },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: COLORS.tag },
  tl: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4 },
  tr: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4 },
  br: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4 },
  scanLine: { position: 'absolute', left: '8%', right: '8%', top: '50%', height: 2, backgroundColor: COLORS.tag, opacity: 0.8 },
  permission: { alignItems: 'center', marginTop: SPACE.xxl, paddingHorizontal: SPACE.l },
  permissionText: { fontFamily: FONTS.body, fontSize: 17, lineHeight: 24, color: COLORS.paper, textAlign: 'center' },
  permissionButton: { marginTop: SPACE.l, backgroundColor: COLORS.tag, borderRadius: 6, paddingHorizontal: SPACE.xl, height: 50, justifyContent: 'center' },
  permissionButtonText: { fontFamily: FONTS.bodySemi, fontSize: 17, color: COLORS.tagInk },
  torch: { position: 'absolute', bottom: SPACE.l, right: SPACE.l, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 20, paddingHorizontal: SPACE.l, height: 40, justifyContent: 'center' },
  torchText: { fontFamily: FONTS.bodyMedium, fontSize: 14, color: COLORS.paper },
  panel: { backgroundColor: COLORS.shelf, paddingHorizontal: SPACE.l, paddingTop: SPACE.l },
  searchRow: { flexDirection: 'row', alignItems: 'center' },
  input: {
    flex: 1,
    height: 52,
    backgroundColor: COLORS.paper,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.rule,
    paddingHorizontal: SPACE.m,
    fontFamily: FONTS.body,
    fontSize: 16,
    color: COLORS.ink,
  },
  go: { marginLeft: SPACE.s, height: 52, paddingHorizontal: SPACE.l, backgroundColor: COLORS.ink, borderRadius: 6, justifyContent: 'center' },
  goText: { fontFamily: FONTS.bodySemi, fontSize: 16, color: COLORS.paper },
  footer: { flexDirection: 'row', justifyContent: 'space-between', marginTop: SPACE.m },
  footerItem: { paddingVertical: SPACE.s, flex: 1 },
  footerLabel: { fontFamily: FONTS.bodySemi, fontSize: 15, color: COLORS.ink },
});
