import { Image } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, ErrorState, Link, Loading, Note, Screen } from '../components/ui';
import { api, type BarcodeResult, type OwnerView, type SearchResult } from '../lib/api';
import { isTypedBarcode } from '../lib/format';
import { rememberScan } from '../lib/storage';
import { useNav } from '../nav';
import { COLORS, FONTS, SPACE } from '../theme';

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'barcode'; result: BarcodeResult }
  | { kind: 'search'; result: SearchResult; query: string };

const SOURCE_NAMES: Record<string, string> = {
  'open-food-facts': 'Open Food Facts',
  'open-beauty-facts': 'Open Beauty Facts',
  'open-products-facts': 'Open Products Facts',
};


export function WhoScreen({ barcode: scanned, query }: { barcode: string | null; query: string | null }) {
  const nav = useNav();
  const typed = query?.trim() ?? '';
  const barcode = scanned ?? (isTypedBarcode(typed) ? typed : null);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setState({ kind: 'loading' });
    const load = barcode
      ? api.barcode(barcode).then((result): State => ({ kind: 'barcode', result }))
      : api.search(query ?? '').then((result): State => ({ kind: 'search', result, query: query ?? '' }));
    load.then(
      (next) => live && setState(next),
      (error: Error) => live && setState({ kind: 'error', message: error.message }),
    );
    return () => {
      live = false;
    };
  }, [barcode, query, attempt]);

  const openShare = useCallback(
    async (owner: OwnerView, productName: string, imageUrl: string | null, code: string | null) => {
      if (!owner.rwaId || !owner.ticker) return;
      const itemId = code ?? `search:${owner.rwaId}`;
      await rememberScan({
        id: itemId,
        productName,
        imageUrl,
        barcode: code,
        ownerName: owner.name,
        ticker: owner.ticker,
        rwaId: owner.rwaId,
        priceAtScan: null,
      });
      nav.push({ name: 'share', rwaId: owner.rwaId, itemId });
    },
    [nav],
  );

  return (
    <Screen title="Who makes this">
      {state.kind === 'loading' ? <Loading label={barcode ? `Looking up ${barcode}` : `Searching for “${query}”`} /> : null}
      {state.kind === 'error' ? <ErrorState message={state.message} onRetry={() => setAttempt((a) => a + 1)} /> : null}
      {state.kind === 'barcode' ? <BarcodeView result={state.result} onOpen={openShare} /> : null}
      {state.kind === 'search' ? <SearchView result={state.result} query={state.query} onOpen={openShare} /> : null}
    </Screen>
  );
}

type OpenShare = (owner: OwnerView, productName: string, imageUrl: string | null, code: string | null) => Promise<void>;

function OwnerChain({ brand, owner }: { brand: string | null; owner: OwnerView }) {
  return (
    <View style={styles.chain}>
      {brand ? (
        <Text style={styles.chainBrand}>
          {brand} <Text style={styles.chainArrow}>→</Text> {owner.name}
        </Text>
      ) : (
        <Text style={styles.chainBrand}>{owner.name}</Text>
      )}
      {owner.ticker ? (
        <View style={styles.tickerTag}>
          <Text style={styles.tickerText}>{owner.ticker}</Text>
        </View>
      ) : null}
    </View>
  );
}

function BarcodeView({ result, onOpen }: { result: BarcodeResult; onOpen: OpenShare }) {
  const nav = useNav();
  const { product, match, verdict } = result;
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState(product?.brands[0] ?? '');

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.productRow}>
        {product?.imageUrl ? (
          <Image source={{ uri: product.imageUrl }} style={styles.photo} contentFit="contain" accessibilityLabel={product.name ?? 'Product photo'} />
        ) : (
          <View style={[styles.photo, styles.photoEmpty]}>
            <Text style={styles.photoEmptyText}>No photo</Text>
          </View>
        )}
        <View style={styles.productText}>
          <Text style={styles.productName}>{product?.name ?? 'Unknown product'}</Text>
          {product?.quantity ? <Text style={styles.meta}>{product.quantity}</Text> : null}
          <Text style={styles.meta}>Barcode {result.barcode}</Text>
          {product ? <Link label={`Listed on ${SOURCE_NAMES[product.source] ?? product.source}`} url={product.sourceUrl} /> : null}
        </View>
      </View>

      {match ? <OwnerChain brand={match.brand} owner={match.owner} /> : null}
      <Text style={styles.verdict}>{verdict.message}</Text>

      {match?.owner.brandListUrl ? (
        <Text style={styles.small}>
          {match.verified ? 'Brand checked against ' : 'Brand ownership from '}
          <Link label={`${match.owner.name}'s own brand list`} url={match.owner.brandListUrl} />
        </Text>
      ) : null}

      {verdict.kind === 'matched' && match ? (
        <Button
          label={`See ${match.owner.ticker} on Solana`}
          busy={busy}
          onPress={async () => {
            setBusy(true);
            try {
              await onOpen(match.owner, product?.name ?? match.brand ?? match.owner.name, product?.imageUrl ?? null, result.barcode);
            } finally {
              setBusy(false);
            }
          }}
          style={{ marginTop: SPACE.xl }}
        />
      ) : (
        <View style={{ marginTop: SPACE.xl }}>
          <Text style={styles.label}>Search the brand or company instead</Text>
          <View style={styles.searchRow}>
            <TextInput
              value={search}
              onChangeText={setSearch}
              onSubmitEditing={() => search.trim().length >= 2 && nav.push({ name: 'who', barcode: null, query: search.trim() })}
              placeholder="Brand, company or barcode"
              placeholderTextColor={COLORS.inkSoft}
              style={styles.input}
              returnKeyType="search"
            />
            <Button
              label="Find"
              disabled={search.trim().length < 2}
              onPress={() => nav.push({ name: 'who', barcode: null, query: search.trim() })}
              style={{ marginLeft: SPACE.s, height: 52 }}
            />
          </View>
          <Button label="Scan another" kind="quiet" onPress={nav.back} style={{ marginTop: SPACE.m }} />
        </View>
      )}
    </ScrollView>
  );
}

function SearchView({ result, query, onOpen }: { result: SearchResult; query: string; onOpen: OpenShare }) {
  const nav = useNav();
  const empty = result.brands.length === 0 && result.rwas.length === 0;
  if (empty) {
    return (
      <View style={styles.content}>
        <Text style={styles.verdict}>Nothing matches “{query}”. Try the brand on the pack, like Milo or Close-Up, or the company, like Nestlé or Unilever.</Text>
        {result.rwaError ? <Note tone="warn">CoinGecko search is unavailable right now: {result.rwaError}</Note> : null}
        <Button label="Back to scan" kind="secondary" onPress={nav.back} style={{ marginTop: SPACE.xl }} />
      </View>
    );
  }
  const knownRwas = new Set(result.brands.map((b) => b.owner.rwaId));
  const extraRwas = result.rwas.filter((r) => !knownRwas.has(r.id));
  return (
    <ScrollView contentContainerStyle={styles.content}>
      {result.brands.map((b) => (
        <Pressable
          key={`${b.owner.id}:${b.brand ?? ''}`}
          accessibilityRole="button"
          disabled={b.verdict.kind !== 'matched'}
          onPress={() => onOpen(b.owner, b.brand ?? b.owner.name, null, null)}
          style={({ pressed }) => [styles.result, pressed && { opacity: 0.8 }]}
        >
          <OwnerChain brand={b.brand} owner={b.owner} />
          <Text style={styles.resultVerdict}>{b.verdict.message}</Text>
        </Pressable>
      ))}
      {extraRwas.length ? <Text style={styles.label}>Companies on CoinGecko</Text> : null}
      {extraRwas.map((r) => (
        <Pressable
          key={r.id}
          accessibilityRole="button"
          onPress={() =>
            onOpen({ id: `rwa:${r.id}`, name: r.name, ticker: r.symbol.toUpperCase(), rwaId: r.id, listed: 'us', brandListUrl: null }, r.name, null, null)
          }
          style={({ pressed }) => [styles.result, pressed && { opacity: 0.8 }]}
        >
          <OwnerChain brand={null} owner={{ id: r.id, name: r.name, ticker: r.symbol.toUpperCase(), rwaId: r.id, listed: 'us', brandListUrl: null }} />
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.l, paddingBottom: SPACE.xxl },
  productRow: { flexDirection: 'row', alignItems: 'flex-start' },
  photo: { width: 120, height: 150, borderRadius: 6, backgroundColor: COLORS.paper },
  photoEmpty: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.rule },
  photoEmptyText: { fontFamily: FONTS.body, color: COLORS.inkSoft },
  productText: { flex: 1, marginLeft: SPACE.l, gap: 4 },
  productName: { fontFamily: FONTS.bodySemi, fontSize: 20, lineHeight: 25, color: COLORS.ink },
  meta: { fontFamily: FONTS.body, fontSize: 14, color: COLORS.inkSoft },
  chain: { marginTop: SPACE.xl, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: SPACE.m },
  chainBrand: { fontFamily: FONTS.tag, fontSize: 30, lineHeight: 34, color: COLORS.ink, flexShrink: 1 },
  chainArrow: { color: COLORS.inkSoft },
  tickerTag: { backgroundColor: COLORS.tag, paddingHorizontal: SPACE.m, paddingVertical: 2, borderRadius: 3 },
  tickerText: { fontFamily: FONTS.tag, fontSize: 30, color: COLORS.tagInk, letterSpacing: 1 },
  verdict: { fontFamily: FONTS.body, fontSize: 17, lineHeight: 24, color: COLORS.ink, marginTop: SPACE.m },
  small: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 20, color: COLORS.inkSoft, marginTop: SPACE.m },
  label: { fontFamily: FONTS.bodySemi, fontSize: 15, color: COLORS.ink, marginBottom: SPACE.s, marginTop: SPACE.l },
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
  result: { backgroundColor: COLORS.paper, borderRadius: 6, padding: SPACE.l, paddingTop: 0, marginBottom: SPACE.m },
  resultVerdict: { fontFamily: FONTS.body, fontSize: 15, lineHeight: 21, color: COLORS.inkSoft, marginTop: SPACE.s },
});
