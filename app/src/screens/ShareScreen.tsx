import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { lagosTime } from '../../../shared/nyse';
import { IssuerTable } from '../components/IssuerTable';
import { MarketStrip } from '../components/MarketStrip';
import { PriceChart } from '../components/PriceChart';
import { Attribution, Button, ErrorState, Loading, Note, Screen } from '../components/ui';
import { api, type Chart, type ShareView } from '../lib/api';
import { remindAtOpen } from '../lib/notify';
import { readAisle, rememberScan } from '../lib/storage';
import { useNav } from '../nav';
import { COLORS, FONTS, SPACE, naira, pct, premiumColor, usd } from '../theme';

const LIVE_REFRESH_MS = 20_000;

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; view: ShareView };

function timeAgo(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

export function ShareScreen({ rwaId, itemId }: { rwaId: string; itemId: string }) {
  const nav = useNav();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [chart, setChart] = useState<Chart | null>(null);
  const [chartError, setChartError] = useState<string | null>(null);
  const [live, setLive] = useState<{ prices: Record<string, number | null>; at: number } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [reminder, setReminder] = useState<{ kind: 'idle' } | { kind: 'set'; at: string; exact: boolean } | { kind: 'error'; message: string }>({ kind: 'idle' });

  const fetchView = useCallback(async () => {
    try {
      const view = await api.share(rwaId);
      setLoad({ kind: 'ready', view });
      const items = await readAisle();
      const item = items.find((i) => i.id === itemId);
      if (item && item.priceAtScan === null && view.reference) {
        await rememberScan({ ...item, priceAtScan: view.reference.price });
      }
    } catch (error) {
      setLoad((prev) => (prev.kind === 'ready' ? prev : { kind: 'error', message: (error as Error).message }));
    }
  }, [rwaId, itemId]);

  useEffect(() => {
    fetchView();
    api.chart(rwaId).then(setChart, (error: Error) => setChartError(error.message));
  }, [fetchView, rwaId]);

  const tradableMints = useMemo(
    () => (load.kind === 'ready' ? load.view.issuers.filter((i) => i.jupiter === 'tradable').map((i) => i.mint) : []),
    [load],
  );

  useEffect(() => {
    if (!tradableMints.length) return;
    let alive = true;
    const tick = () =>
      api.prices(tradableMints).then(
        (r) => alive && setLive({ prices: r.prices, at: Date.now() }),
        () => undefined,
      );
    tick();
    const timer = setInterval(tick, LIVE_REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [tradableMints]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchView();
    setRefreshing(false);
  };

  if (load.kind === 'loading') return <Screen title="The share"><Loading label="Pricing every issuer on Solana" /></Screen>;
  if (load.kind === 'error') return <Screen title="The share"><ErrorState message={load.message} onRetry={() => { setLoad({ kind: 'loading' }); fetchView(); }} /></Screen>;

  const { view } = load;
  const best = view.issuers.find((i) => i.coinId === view.best?.coinId) ?? null;
  const bestLive = best ? (live?.prices[best.mint] ?? best.priceUsd) : null;
  const shownPrice = bestLive ?? view.rwa.tokenizedPrice;
  const bestCost = best?.costs.find((c) => c.usd === 5) ?? null;
  const ticker = view.owner?.ticker ?? view.rwa.symbol;
  const productName = view.owner?.name ?? view.rwa.name;

  const waitForOpen = async () => {
    if (!view.market.nextOpen) return;
    try {
      const scheduled = await remindAtOpen(view.market.nextOpen, { rwaId, itemId, ticker, productName });
      setReminder({ kind: 'set', ...scheduled });
    } catch (error) {
      setReminder({ kind: 'error', message: (error as Error).message });
    }
  };

  return (
    <Screen title={view.owner?.name ?? view.rwa.name}>
      <MarketStrip status={view.market} />
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <View style={styles.priceRow}>
          {view.rwa.imageUrl ? <Image source={{ uri: view.rwa.imageUrl }} style={styles.logo} /> : null}
          <View style={{ flex: 1 }}>
            <Text style={styles.priceLabel}>{best ? `${best.symbol} on Solana` : `${ticker} tokenized`}</Text>
            <Text style={styles.price}>{shownPrice ? usd(shownPrice) : 'No price'}</Text>
            {shownPrice && view.fx ? <Text style={styles.naira}>{naira(shownPrice * view.fx.ngnPerUsd)} per token</Text> : null}
          </View>
          {view.rwa.change24hPct !== null ? (
            <Text style={[styles.change, { color: view.rwa.change24hPct >= 0 ? COLORS.aisle : COLORS.markup }]}>{pct(view.rwa.change24hPct)} 24h</Text>
          ) : null}
        </View>
        {live ? <Text style={styles.liveNote}>Live onchain price, refreshed every 20 seconds</Text> : null}

        {view.referenceWarning ? (
          <View style={[styles.tag, styles.tagWarn]}>
            <Text style={[styles.tagHeadline, { color: COLORS.markup }]}>Prices disagree</Text>
            <Text style={styles.tagBody}>{view.referenceWarning}</Text>
          </View>
        ) : view.headline && bestCost?.premiumPct != null ? (
          <View style={styles.tag} accessibilityRole="summary">
            <View style={styles.tagNotch} />
            <Text style={[styles.tagHeadline, { color: premiumColor(bestCost.premiumPct) === COLORS.ink ? COLORS.tagInk : premiumColor(bestCost.premiumPct) }]}>
              {view.headline}
            </Text>
            {view.reference ? (
              <Text style={styles.tagBody}>
                {view.reference.label}, updated {timeAgo(view.reference.asOf)}. Buying $5 costs {usd(bestCost.allInCostUsd ?? 0)} more than the real
                share, network charge included.
              </Text>
            ) : null}
          </View>
        ) : (
          <Note tone="warn">No Solana issuer can be bought through Jupiter for {ticker} right now, so there is no price to compare.</Note>
        )}

        <View style={styles.section}>
          {chart ? (
            <PriceChart points={chart.points} series={chart.series} reference={view.reference?.price ?? null} />
          ) : chartError ? (
            <Note tone="warn">The 30-day chart didn't load: {chartError}</Note>
          ) : (
            <Loading label="Loading 30 days" />
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Every issuer on Solana</Text>
          <IssuerTable issuers={view.issuers} bestCoinId={view.best?.coinId ?? null} />
          {view.best ? <Text style={styles.why}>{view.best.reason}.</Text> : null}
        </View>

        <Text style={styles.disclaimer}>
          You buy a token that tracks {ticker}'s price. It is not a share and carries no shareholder rights. Each issuer's terms say who may hold
          it.
        </Text>

        {best ? (
          <Button
            label={`Buy ${best.symbol} with USDC`}
            onPress={() => nav.push({ name: 'buy', rwaId, itemId, mint: best.mint, symbol: best.symbol })}
            style={{ marginTop: SPACE.l }}
          />
        ) : null}
        {!view.market.open && view.market.nextOpen ? (
          reminder.kind === 'set' ? (
            <Note tone="good">
              {reminder.exact
                ? `We'll remind you at ${reminder.at} Lagos time, when New York opens.`
                : `We'll remind you around ${reminder.at} Lagos time. Android may send it up to an hour late unless you allow Alarms & reminders for Aislemark in Settings.`}
            </Note>
          ) : (
            <>
              <Button
                label={`Wait for the open (${lagosTime(view.market.nextOpen)} Lagos)`}
                kind="secondary"
                onPress={waitForOpen}
                style={{ marginTop: SPACE.m }}
              />
              {reminder.kind === 'error' ? <Note tone="warn">{reminder.message}</Note> : null}
            </>
          )
        ) : null}

        {view.notes.length ? (
          <View style={{ marginTop: SPACE.l, gap: SPACE.xs }}>
            {view.notes.map((n) => (
              <Text key={n} style={styles.sourceNote}>
                {n}
              </Text>
            ))}
          </View>
        ) : null}
        {view.stale ? <Note tone="warn">Some numbers are from our cache because CoinGecko is rate-limiting. Pull down to refresh.</Note> : null}
        <Attribution style={{ marginTop: SPACE.l }} detail="Swaps priced by Jupiter" />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.l, paddingBottom: SPACE.xxl },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.m },
  logo: { width: 48, height: 48, borderRadius: 24, backgroundColor: COLORS.paper },
  priceLabel: { fontFamily: FONTS.bodyMedium, fontSize: 14, color: COLORS.inkSoft },
  price: { fontFamily: FONTS.tag, fontSize: 46, lineHeight: 50, color: COLORS.ink },
  naira: { fontFamily: FONTS.bodyMedium, fontSize: 16, color: COLORS.ink },
  change: { fontFamily: FONTS.tag, fontSize: 20, alignSelf: 'flex-start', marginTop: SPACE.l },
  liveNote: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.inkSoft, marginTop: SPACE.xs },
  tag: { marginTop: SPACE.l, backgroundColor: COLORS.tag, borderRadius: 4, padding: SPACE.l, paddingLeft: SPACE.xl },
  tagWarn: { backgroundColor: COLORS.markupSoft },
  tagNotch: { position: 'absolute', left: 8, top: '50%', marginTop: -6, width: 12, height: 12, borderRadius: 6, backgroundColor: COLORS.shelf },
  tagHeadline: { fontFamily: FONTS.tag, fontSize: 26, lineHeight: 29, color: COLORS.tagInk },
  tagBody: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 20, color: COLORS.tagInk, marginTop: SPACE.s },
  section: { marginTop: SPACE.xl },
  sectionTitle: { fontFamily: FONTS.tag, fontSize: 22, color: COLORS.ink, marginBottom: SPACE.s },
  why: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 20, color: COLORS.ink, marginTop: SPACE.s },
  disclaimer: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 20, color: COLORS.inkSoft, marginTop: SPACE.xl },
  sourceNote: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.inkSoft },
});
