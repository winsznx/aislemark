import { SeekerConnectButton } from '@solana-mobile/seeker-connect-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Attribution, Button, ErrorState, Link, Loading, Note, Screen } from '../components/ui';
import { api, type IssuerRow, type Quote, type ShareView } from '../lib/api';
import { saveWallet } from '../lib/storage';
import { connect, describeWalletError, disconnect, restore, signAndSendBase64 } from '../lib/wallet';
import { useNav } from '../nav';
import { COLORS, FONTS, SPACE, naira, premiumColor, usd } from '../theme';

const PRESETS = [1, 5, 10, 25, 50, 100] as const;
const MIN_USD = 1;
const MAX_USD = 100;

interface Priced {
  issuer: IssuerRow;
  quote: Quote;
}

type QuoteState = { kind: 'loading' } | { kind: 'ready'; options: Priced[]; failed: string[] } | { kind: 'error'; message: string };

function shortAddress(a: string): string {
  return `${a.slice(0, 4)}…${a.slice(-4)}`;
}

/** Ranks by what each issuer would hand over for the same dollars, valued at the real share. */
function rank(options: Priced[]): Priced[] {
  return [...options].sort((a, b) => (a.quote.premiumPct ?? a.quote.executablePrice) - (b.quote.premiumPct ?? b.quote.executablePrice));
}

function whyLine(best: Priced, others: Priced[], usdAmount: number, blocked: string[]): string {
  const parts: string[] = [];
  const next = others[0];
  if (next && best.quote.premiumPct !== null && next.quote.premiumPct !== null) {
    const saving = ((next.quote.premiumPct - best.quote.premiumPct) / 100) * usdAmount;
    parts.push(`${best.issuer.symbol} gives you ${usd(Math.max(saving, 0))} more of the share than ${next.issuer.symbol} for $${usdAmount}`);
  } else {
    parts.push(`${best.issuer.symbol} is the only issuer Jupiter can fill from USDC right now`);
  }
  if (blocked.length) parts.push(`${blocked.join(', ')} can't be bought through Jupiter`);
  return `${parts.join('. ')}.`;
}

export function BuyScreen({ rwaId, itemId, mint, symbol }: { rwaId: string; itemId: string; mint: string; symbol: string }) {
  const nav = useNav();
  const [amount, setAmount] = useState(5);
  const [share, setShare] = useState<ShareView | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [quotes, setQuotes] = useState<QuoteState>({ kind: 'loading' });
  const [wallet, setWallet] = useState<string | null>(null);
  const [usdc, setUsdc] = useState<number | null>(null);
  const [busy, setBusy] = useState<'connect' | 'buy' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    api.share(rwaId).then(setShare, (e: Error) => setShareError(e.message));
    restore('mainnet').then(
      (auth) => setWallet(auth?.accounts[0]?.address ?? null),
      () => setWallet(null),
    );
  }, [rwaId]);

  useEffect(() => {
    if (!wallet) return;
    api.aisle(wallet, []).then((h) => setUsdc(h.usdc), () => setUsdc(null));
  }, [wallet]);

  const tradable = useMemo(() => share?.issuers.filter((i) => i.jupiter === 'tradable') ?? [], [share]);
  const blocked = useMemo(() => share?.issuers.filter((i) => i.jupiter !== 'tradable').map((i) => i.symbol) ?? [], [share]);

  useEffect(() => {
    if (!tradable.length) return;
    const id = ++requestId.current;
    setQuotes({ kind: 'loading' });
    const timer = setTimeout(async () => {
      const results = await Promise.allSettled(tradable.map((issuer) => api.quote(issuer.mint, rwaId, amount).then((quote) => ({ issuer, quote }))));
      if (id !== requestId.current) return;
      const options = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
      const failed = results.flatMap((r, i) => (r.status === 'rejected' ? [tradable[i]!.symbol] : []));
      if (!options.length) {
        const first = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
        setQuotes({ kind: 'error', message: (first?.reason as Error | undefined)?.message ?? 'No quote' });
        return;
      }
      setQuotes({ kind: 'ready', options: rank(options), failed });
    }, 350);
    return () => clearTimeout(timer);
  }, [tradable, amount, rwaId]);

  const onConnect = useCallback(async () => {
    setBusy('connect');
    setError(null);
    try {
      const address = await connect('mainnet');
      await saveWallet(address);
      setWallet(address);
    } catch (e) {
      setError(describeWalletError(e));
    } finally {
      setBusy(null);
    }
  }, []);

  const onDisconnect = async () => {
    await disconnect().catch(() => undefined);
    await saveWallet(null);
    setWallet(null);
    setUsdc(null);
  };

  const best = quotes.kind === 'ready' ? quotes.options[0] : undefined;

  const onBuy = async () => {
    if (!wallet || !best) return;
    setBusy('buy');
    setError(null);
    try {
      const built = await api.swap(best.issuer.mint, amount, wallet);
      const signature = await signAndSendBase64(built.swapTransaction);
      nav.replace({ name: 'receipt', signature, itemId, rwaId, mint: best.issuer.mint, symbol: best.issuer.symbol, owner: wallet, usd: amount });
    } catch (e) {
      setError(describeWalletError(e));
    } finally {
      setBusy(null);
    }
  };

  if (shareError) return <Screen title={`Buy ${symbol}`}><ErrorState message={shareError} onRetry={() => { setShareError(null); api.share(rwaId).then(setShare, (e: Error) => setShareError(e.message)); }} /></Screen>;
  if (!share) return <Screen title={`Buy ${symbol}`}><Loading label="Finding the cheapest issuer" /></Screen>;

  const short = usdc !== null && usdc < amount;
  const ngn = share.fx ? amount * share.fx.ngnPerUsd : null;

  return (
    <Screen title={`Buy ${share.owner?.ticker ?? share.rwa.symbol}`}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.amount}>${amount}</Text>
        {ngn ? <Text style={styles.ngn}>about {naira(ngn)}, paid in USDC</Text> : null}
        <View style={styles.pad}>
          {PRESETS.map((p) => (
            <Pressable
              key={p}
              accessibilityRole="button"
              accessibilityState={{ selected: p === amount }}
              onPress={() => setAmount(p)}
              style={[styles.key, p === amount && styles.keyActive]}
            >
              <Text style={[styles.keyText, p === amount && styles.keyTextActive]}>${p}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.stepper}>
          <Button label="− $1" kind="secondary" disabled={amount <= MIN_USD} onPress={() => setAmount((a) => Math.max(MIN_USD, a - 1))} style={{ flex: 1 }} />
          <Button label="+ $1" kind="secondary" disabled={amount >= MAX_USD} onPress={() => setAmount((a) => Math.min(MAX_USD, a + 1))} style={{ flex: 1 }} />
        </View>

        <View style={styles.quoteBox}>
          {quotes.kind === 'loading' ? <Loading label="Quoting every issuer through Jupiter" /> : null}
          {quotes.kind === 'error' ? <Note tone="warn">{quotes.message}</Note> : null}
          {quotes.kind === 'ready' && best ? (
            <>
              <Text style={styles.pick}>
                You get {best.quote.tokensOut.toFixed(5)} {best.issuer.symbol}
              </Text>
              <Text style={styles.pickSub}>
                at {usd(best.quote.executablePrice)} each
                {best.quote.premiumPct !== null ? (
                  <Text style={{ color: premiumColor(best.quote.premiumPct) }}>, {best.quote.premiumLine}</Text>
                ) : null}
              </Text>
              <Text style={styles.why}>{whyLine(best, quotes.options.slice(1), amount, blocked)}</Text>
              <Text style={styles.fine}>
                At least {best.quote.minTokensOut.toFixed(5)} {best.issuer.symbol} or the swap cancels (1% slippage limit). Route: {best.quote.route.join(', ')}.
              </Text>
              {best.quote.referenceWarning ? <Note tone="warn">{best.quote.referenceWarning}</Note> : null}
              {quotes.failed.length ? <Text style={styles.fine}>No quote right now for {quotes.failed.join(', ')}.</Text> : null}
            </>
          ) : null}
        </View>

        {best ? (
          <Text style={styles.terms}>
            {best.issuer.symbol} is issued by {best.issuer.terms.name}. {best.issuer.terms.eligibility}{' '}
            {best.issuer.terms.termsUrl ? <Link label="Read the terms" url={best.issuer.terms.termsUrl} /> : null}
          </Text>
        ) : null}

        {wallet ? (
          <View style={styles.walletRow}>
            <Text style={styles.walletText}>
              Wallet {shortAddress(wallet)}
              {usdc !== null ? `, ${usdc.toFixed(2)} USDC` : ''}
            </Text>
            <Text style={styles.switch} onPress={onDisconnect}>
              Disconnect
            </Text>
          </View>
        ) : null}

        {short ? <Note tone="warn">This wallet has {usdc!.toFixed(2)} USDC. Add USDC on Solana or pick a smaller amount.</Note> : null}
        {error ? <Note tone="warn">{error}</Note> : null}

        {wallet ? (
          <Button
            label={best ? `Buy $${amount} of ${best.issuer.symbol}` : 'Buy'}
            onPress={onBuy}
            busy={busy === 'buy'}
            disabled={!best || short}
            style={{ marginTop: SPACE.l }}
          />
        ) : (
          <View style={{ marginTop: SPACE.l }}>
            <SeekerConnectButton style={styles.seeker} theme="light" enabled={busy === null} onPress={onConnect} />
            <Text style={styles.fine}>Works with any Solana Mobile Wallet Adapter wallet: Seed Vault, Phantom, Solflare.</Text>
          </View>
        )}
        <Text style={styles.fine}>One signature in your wallet. Aislemark never holds your funds and charges no fee. Solana network charges apply.</Text>
        <Attribution detail="Swap by Jupiter" />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.l, paddingBottom: SPACE.xxl },
  amount: { fontFamily: FONTS.tag, fontSize: 72, lineHeight: 76, color: COLORS.ink, textAlign: 'center' },
  ngn: { fontFamily: FONTS.bodyMedium, fontSize: 16, color: COLORS.inkSoft, textAlign: 'center' },
  pad: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.s, marginTop: SPACE.l },
  key: { width: '31.5%', height: 52, borderRadius: 6, backgroundColor: COLORS.paper, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.rule },
  keyActive: { backgroundColor: COLORS.tag, borderColor: COLORS.tag },
  keyText: { fontFamily: FONTS.tagSemi, fontSize: 22, color: COLORS.ink },
  keyTextActive: { color: COLORS.tagInk },
  stepper: { flexDirection: 'row', gap: SPACE.s, marginTop: SPACE.s },
  quoteBox: { marginTop: SPACE.xl, backgroundColor: COLORS.paper, borderRadius: 6, padding: SPACE.l, minHeight: 120, justifyContent: 'center' },
  pick: { fontFamily: FONTS.tag, fontSize: 28, color: COLORS.ink },
  pickSub: { fontFamily: FONTS.bodyMedium, fontSize: 16, color: COLORS.ink, marginTop: 2 },
  why: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 20, color: COLORS.ink, marginTop: SPACE.m },
  fine: { fontFamily: FONTS.body, fontSize: 12, lineHeight: 17, color: COLORS.inkSoft, marginTop: SPACE.s },
  terms: { fontFamily: FONTS.body, fontSize: 13, lineHeight: 19, color: COLORS.inkSoft, marginTop: SPACE.l },
  walletRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: SPACE.l },
  walletText: { fontFamily: FONTS.bodySemi, fontSize: 15, color: COLORS.ink },
  switch: { fontFamily: FONTS.bodyMedium, fontSize: 15, color: COLORS.aisle },
  seeker: { alignSelf: 'stretch', height: 56 },
});
