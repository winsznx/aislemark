import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Attribution, Button, Note, Screen } from '../components/ui';
import { api, type Holdings } from '../lib/api';
import { type AisleItem, forgetItem, readAisle } from '../lib/storage';
import { restore } from '../lib/wallet';
import { useNav } from '../nav';
import { COLORS, FONTS, SPACE, pct, usd } from '../theme';

interface Live {
  prices: Record<string, number | null>;
  holdings: Holdings | null;
  error: string | null;
}

function averagePaid(item: AisleItem): { mint: string; symbol: string; perToken: number; usdc: number; tokens: number } | null {
  const first = item.purchases[0];
  if (!first) return null;
  const same = item.purchases.filter((p) => p.mint === first.mint);
  const usdc = same.reduce((s, p) => s + p.usdcPaid, 0);
  const tokens = same.reduce((s, p) => s + p.tokensReceived, 0);
  return { mint: first.mint, symbol: first.symbol, perToken: usdc / tokens, usdc, tokens };
}

function Tile({ item, live, onPress, onLongPress }: { item: AisleItem; live: Live; onPress: () => void; onLongPress: () => void }) {
  const paid = averagePaid(item);
  const now = paid ? live.prices[paid.mint] : null;
  const change = paid && now ? (now / paid.perToken - 1) * 100 : null;
  const held = paid ? live.holdings?.holdings.find((h) => h.mint === paid.mint) : undefined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Opens the share. Long press to remove."
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.tile, pressed && { opacity: 0.85 }]}
    >
      <View style={styles.photoBox}>
        {item.imageUrl ? (
          <Image source={{ uri: item.imageUrl }} style={styles.photo} contentFit="contain" />
        ) : (
          <Text style={styles.photoTicker}>{item.ticker}</Text>
        )}
        <View style={[styles.badge, change === null ? styles.badgeIdle : change >= 0 ? styles.badgeUp : styles.badgeDown]}>
          <Text style={[styles.badgeText, change !== null && { color: COLORS.paper }]}>
            {change === null ? (paid ? '…' : item.barcode ? 'Scanned' : 'Looked up') : pct(change)}
          </Text>
        </View>
      </View>
      <Text style={styles.name} numberOfLines={2}>
        {item.productName}
      </Text>
      <Text style={styles.ticker}>
        {item.ownerName}, {item.ticker}
      </Text>
      {paid ? (
        <Text style={styles.detail}>
          Bought {usd(paid.usdc)} of {paid.symbol} at {usd(paid.perToken)}
          {held ? `. In wallet: ${held.amount.toFixed(5)}${held.valueUsd !== null ? `, ${usd(held.valueUsd)}` : ''}` : ''}
        </Text>
      ) : (
        <Text style={styles.detail}>{item.barcode ? 'Scanned' : 'Looked up'} {new Date(item.scannedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</Text>
      )}
    </Pressable>
  );
}

export function AisleScreen() {
  const nav = useNav();
  const [items, setItems] = useState<AisleItem[] | null>(null);
  const [live, setLive] = useState<Live>({ prices: {}, holdings: null, error: null });
  const [refreshing, setRefreshing] = useState(false);

  const mints = useMemo(() => [...new Set((items ?? []).flatMap((i) => i.purchases.map((p) => p.mint)))], [items]);

  const loadLive = useCallback(async (forMints: string[]) => {
    if (!forMints.length) return;
    try {
      const [prices, auth] = await Promise.all([api.prices(forMints), restore('mainnet').catch(() => null)]);
      const owner = auth?.accounts[0]?.address;
      const holdings = owner ? await api.aisle(owner, forMints) : null;
      setLive({ prices: prices.prices, holdings, error: null });
    } catch (error) {
      setLive((prev) => ({ ...prev, error: (error as Error).message }));
    }
  }, []);

  useEffect(() => {
    readAisle().then(setItems, () => setItems([]));
  }, []);

  useEffect(() => {
    loadLive(mints);
  }, [mints, loadLive]);

  const onRefresh = async () => {
    setRefreshing(true);
    const next = await readAisle();
    setItems(next);
    await loadLive([...new Set(next.flatMap((i) => i.purchases.map((p) => p.mint)))]);
    setRefreshing(false);
  };

  const bought = (items ?? []).filter((i) => i.purchases.length).length;

  return (
    <Screen title="My aisle">
      {items === null ? null : items.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>Your aisle is empty</Text>
          <Text style={styles.emptyText}>Scan something from your kitchen or bag. Every product you scan or buy lands here.</Text>
          <Button label="Scan a product" onPress={() => nav.reset({ name: 'scan' })} style={{ alignSelf: 'stretch', marginTop: SPACE.xl }} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(i) => i.id}
          numColumns={2}
          columnWrapperStyle={{ gap: SPACE.m }}
          contentContainerStyle={styles.grid}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListHeaderComponent={
            <View style={{ marginBottom: SPACE.m }}>
              <Text style={styles.summary}>
                {items.length} product{items.length === 1 ? '' : 's'}, {bought} bought. Change is the token price now against what you paid.
              </Text>
              {live.error ? <Note tone="warn">Live prices didn't load: {live.error}</Note> : null}
            </View>
          }
          renderItem={({ item }) => (
            <Tile
              item={item}
              live={live}
              onPress={() => nav.push({ name: 'share', rwaId: item.rwaId, itemId: item.id })}
              onLongPress={async () => {
                await forgetItem(item.id);
                setItems(await readAisle());
              }}
            />
          )}
          ListFooterComponent={<Attribution style={{ marginTop: SPACE.l }} detail={live.holdings ? 'Balances read from your wallet on Solana' : undefined} />}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { padding: SPACE.l, paddingBottom: SPACE.xxl, gap: SPACE.m },
  summary: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 20, color: COLORS.inkSoft },
  tile: { flex: 1, backgroundColor: COLORS.paper, borderRadius: 6, padding: SPACE.m, maxWidth: '48.5%' },
  photoBox: { height: 120, alignItems: 'center', justifyContent: 'center' },
  photo: { width: '100%', height: '100%' },
  photoTicker: { fontFamily: FONTS.tag, fontSize: 40, color: COLORS.rule },
  badge: { position: 'absolute', top: 0, right: 0, paddingHorizontal: SPACE.s, paddingVertical: 2, borderRadius: 3 },
  badgeIdle: { backgroundColor: COLORS.tag },
  badgeUp: { backgroundColor: COLORS.aisle },
  badgeDown: { backgroundColor: COLORS.markup },
  badgeText: { fontFamily: FONTS.tag, fontSize: 16, color: COLORS.tagInk },
  name: { fontFamily: FONTS.bodySemi, fontSize: 15, lineHeight: 19, color: COLORS.ink, marginTop: SPACE.s },
  ticker: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.inkSoft, marginTop: 2 },
  detail: { fontFamily: FONTS.body, fontSize: 12, lineHeight: 16, color: COLORS.ink, marginTop: SPACE.xs },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACE.xxl },
  emptyTitle: { fontFamily: FONTS.tag, fontSize: 30, color: COLORS.ink },
  emptyText: { fontFamily: FONTS.body, fontSize: 16, lineHeight: 23, color: COLORS.inkSoft, textAlign: 'center', marginTop: SPACE.m },
});
