import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Attribution, Button, Note, Screen } from '../components/ui';
import { api, type Receipt } from '../lib/api';
import { type AisleItem, readAisle, recordPurchase } from '../lib/storage';
import { useNav } from '../nav';
import { COLORS, FONTS, SPACE, pct, usd } from '../theme';

const POLL_MS = 2500;
const GIVE_UP_MS = 90_000;

interface Props {
  signature: string;
  itemId: string;
  rwaId: string;
  mint: string;
  symbol: string;
  owner: string;
  usd: number;
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, strong && styles.rowStrong]}>{value}</Text>
    </View>
  );
}

/** Reads the swap back from the chain until it confirms, then files the product in My aisle. */
export function ReceiptScreen({ signature, itemId, rwaId, mint, symbol, owner, usd: amount }: Props) {
  const nav = useNav();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [item, setItem] = useState<AisleItem | null>(null);
  const filed = useRef(false);

  useEffect(() => {
    readAisle().then((items) => setItem(items.find((i) => i.id === itemId) ?? null), () => setItem(null));
  }, [itemId]);

  useEffect(() => {
    let alive = true;
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const r = await api.receipt(signature, owner, mint, rwaId);
        if (!alive) return;
        setReceipt(r);
        setError(null);
        if (r.status === 'confirmed' && r.usdcPaid && r.tokensReceived && !filed.current) {
          filed.current = true;
          await recordPurchase(itemId, {
            signature,
            symbol,
            mint,
            usdcPaid: r.usdcPaid,
            tokensReceived: r.tokensReceived,
            paidPerToken: r.paidPerToken ?? r.usdcPaid / r.tokensReceived,
            premiumPct: r.premiumPct,
            at: r.blockTime ?? new Date().toISOString(),
          });
        }
        if (r.status !== 'not-found') return;
      } catch (e) {
        if (alive) setError((e as Error).message);
      }
      if (Date.now() - started > GIVE_UP_MS) {
        if (alive) setTimedOut(true);
        return;
      }
      timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [signature, owner, mint, rwaId, itemId, symbol]);

  const confirmed = receipt?.status === 'confirmed';
  const failed = receipt?.status === 'failed';
  const solscan = `https://solscan.io/tx/${signature}`;

  return (
    <Screen title="Receipt">
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.paper}>
          <Text style={styles.store}>AISLEMARK</Text>
          <Text style={styles.status}>
            {confirmed ? 'Confirmed on Solana' : failed ? 'The swap failed on chain' : timedOut ? 'Still not confirmed' : 'Confirming on Solana'}
          </Text>
          {receipt?.blockTime ? <Text style={styles.time}>{new Date(receipt.blockTime).toUTCString()}</Text> : null}
          <View style={styles.cut} />
          {item ? (
            <View style={styles.itemRow}>
              {item.imageUrl ? <Image source={{ uri: item.imageUrl }} style={styles.thumb} contentFit="contain" /> : null}
              <View style={{ flex: 1 }}>
                <Text style={styles.itemName}>{item.productName}</Text>
                <Text style={styles.itemOwner}>
                  {item.ownerName}, {item.ticker}
                </Text>
              </View>
            </View>
          ) : null}
          <Row label="You chose" value={`$${amount} of ${symbol}`} />
          {confirmed && receipt ? (
            <>
              <Row label="USDC paid" value={receipt.usdcPaid !== null ? receipt.usdcPaid.toFixed(4) : 'unknown'} />
              <Row label={`${symbol} received`} value={receipt.tokensReceived !== null ? receipt.tokensReceived.toFixed(6) : 'unknown'} />
              {receipt.paidPerToken ? <Row label="Paid per token" value={usd(receipt.paidPerToken)} /> : null}
              {receipt.reference ? <Row label="Real share now" value={usd(receipt.reference.price)} /> : null}
              {receipt.premiumPct !== null ? (
                <Row label="Against the real share" value={pct(receipt.premiumPct, 2)} strong />
              ) : null}
              {receipt.feeSol !== null ? <Row label="Network charge" value={`${receipt.feeSol.toFixed(6)} SOL`} /> : null}
            </>
          ) : null}
          <View style={styles.cut} />
          <Text style={styles.sigLabel}>Transaction</Text>
          <Text style={styles.sig} selectable>
            {signature}
          </Text>
        </View>

        {failed && receipt?.error ? <Note tone="warn">Solana rejected the swap ({receipt.error}). No USDC left your wallet except the network charge.</Note> : null}
        {timedOut && !confirmed ? (
          <Note tone="warn">Solana hasn't confirmed this yet. It may have expired. Check Solscan before trying again.</Note>
        ) : null}
        {error && !receipt ? <Note tone="warn">{error}</Note> : null}
        {confirmed ? <Note tone="good">Added to My aisle. The token tracks {item?.ticker ?? 'the share'}'s price. It is not a share.</Note> : null}

        <Button label="Open on Solscan" kind="secondary" onPress={() => Linking.openURL(solscan)} style={{ marginTop: SPACE.l }} />
        <Button label="Go to My aisle" onPress={() => nav.reset({ name: 'aisle' })} style={{ marginTop: SPACE.m }} />
        <Attribution style={{ marginTop: SPACE.l }} detail="Read back from Solana" />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.l, paddingBottom: SPACE.xxl },
  paper: { backgroundColor: COLORS.receipt, padding: SPACE.l, borderRadius: 2, borderWidth: 1, borderColor: COLORS.rule },
  store: { fontFamily: FONTS.tag, fontSize: 26, letterSpacing: 4, color: COLORS.ink, textAlign: 'center' },
  status: { fontFamily: FONTS.bodySemi, fontSize: 16, color: COLORS.ink, textAlign: 'center', marginTop: SPACE.xs },
  time: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.inkSoft, textAlign: 'center', marginTop: 2 },
  cut: { borderBottomWidth: 1, borderStyle: 'dashed', borderColor: COLORS.inkSoft, marginVertical: SPACE.m },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.m, marginBottom: SPACE.m },
  thumb: { width: 52, height: 64 },
  itemName: { fontFamily: FONTS.bodySemi, fontSize: 16, color: COLORS.ink },
  itemOwner: { fontFamily: FONTS.body, fontSize: 14, color: COLORS.inkSoft },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  rowLabel: { fontFamily: FONTS.body, fontSize: 15, color: COLORS.ink },
  rowValue: { fontFamily: FONTS.bodyMedium, fontSize: 15, color: COLORS.ink },
  rowStrong: { fontFamily: FONTS.tag, fontSize: 20 },
  sigLabel: { fontFamily: FONTS.bodySemi, fontSize: 13, color: COLORS.inkSoft },
  sig: { fontFamily: FONTS.mono, fontSize: 12, color: COLORS.ink, marginTop: 2 },
});
