import { StyleSheet, Text, View } from 'react-native';
import type { IssuerRow } from '../lib/api';
import { COLORS, FONTS, SPACE, compactUsd, usd } from '../theme';
import { Link } from './ui';

const SIZES = [5, 50, 500] as const;

function statusLine(row: IssuerRow): string | null {
  switch (row.jupiter) {
    case 'tradable':
      return null;
    case 'not-tradable':
      return "Can't be bought through Jupiter";
    case 'no-route':
      return 'No Jupiter route from USDC right now';
    default:
      return row.jupiterNote ? `No quote: ${row.jupiterNote}` : 'No quote right now';
  }
}

export function IssuerTable({ issuers, bestCoinId }: { issuers: IssuerRow[]; bestCoinId: string | null }) {
  if (!issuers.length) {
    return <Text style={styles.empty}>No issuer has put this share on Solana yet.</Text>;
  }
  return (
    <View style={styles.table}>
      <View style={[styles.row, styles.headRow]}>
        <Text style={[styles.head, styles.nameCol]}>Token</Text>
        {SIZES.map((s) => (
          <Text key={s} style={[styles.head, styles.sizeCol]}>
            ${s}
          </Text>
        ))}
      </View>
      {issuers.map((row) => {
        const status = statusLine(row);
        const isBest = row.coinId === bestCoinId;
        return (
          <View key={row.coinId} style={[styles.issuer, isBest && styles.best]}>
            <View style={styles.row}>
              <View style={styles.nameCol}>
                <Text style={styles.symbol}>
                  {row.symbol}
                  {isBest ? <Text style={styles.bestMark}>  cheapest</Text> : null}
                </Text>
                <Text style={styles.issuerName}>{row.terms.name}</Text>
              </View>
              {SIZES.map((size) => {
                const cost = row.costs.find((c) => c.usd === size);
                return (
                  <View key={size} style={styles.sizeCol}>
                    {cost?.premiumPct != null ? (
                      <>
                        <Text style={[styles.premium, { color: cost.premiumPct > 2 ? COLORS.markup : cost.premiumPct <= 0.5 ? COLORS.aisle : COLORS.ink }]}>
                          {cost.premiumPct >= 0 ? '+' : ''}
                          {cost.premiumPct.toFixed(2)}%
                        </Text>
                        <Text style={styles.cost}>{cost.allInCostUsd != null ? usd(Math.max(cost.allInCostUsd, 0)) : ''}</Text>
                      </>
                    ) : cost ? (
                      <Text style={styles.cost}>{usd(cost.executablePrice)}</Text>
                    ) : (
                      <Text style={styles.dash}>no route</Text>
                    )}
                  </View>
                );
              })}
            </View>
            <Text style={styles.detail}>
              {poolLine(row)}
            </Text>
            {status ? <Text style={styles.status}>{status}</Text> : null}
            <Text style={styles.eligibility}>{row.terms.eligibility}</Text>
            {row.terms.termsUrl ? <Link label={`${row.terms.name} terms`} url={row.terms.termsUrl} /> : null}
          </View>
        );
      })}
      <Text style={styles.footnote}>Each size shows the premium over the real share and what it costs you in dollars, network charge included.</Text>
    </View>
  );
}

const DEX_ACRONYMS = new Set(['amm', 'clmm', 'cpmm', 'dlmm', 'v2', 'v3']);

function dexName(id: string): string {
  return id
    .split('-')
    .map((word) => (DEX_ACRONYMS.has(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ');
}

function poolLine(row: IssuerRow): string {
  if (!row.topPool && !row.liquidityUsd) return 'No Solana pool tracked by CoinGecko';
  const parts = [row.liquidityUsd != null ? `Pool liquidity ${compactUsd(row.liquidityUsd)}` : 'Pool liquidity unknown'];
  if (row.uniqueTraders24h != null) parts.push(`${row.uniqueTraders24h} traders in 24h`);
  const line = parts.join(', ');
  return row.topPool?.dex ? `${line} on ${dexName(row.topPool.dex)}` : line;
}

const styles = StyleSheet.create({
  table: { backgroundColor: COLORS.paper, borderRadius: 6, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  headRow: { paddingHorizontal: SPACE.m, paddingVertical: SPACE.s, borderBottomWidth: 1, borderBottomColor: COLORS.rule },
  head: { fontFamily: FONTS.bodySemi, fontSize: 13, color: COLORS.inkSoft },
  nameCol: { flex: 1.5 },
  sizeCol: { flex: 1, alignItems: 'flex-end', textAlign: 'right' },
  issuer: { padding: SPACE.m, borderBottomWidth: 1, borderBottomColor: COLORS.rule, gap: 4 },
  best: { backgroundColor: COLORS.aisleSoft },
  symbol: { fontFamily: FONTS.tag, fontSize: 22, color: COLORS.ink },
  bestMark: { fontFamily: FONTS.bodySemi, fontSize: 12, color: COLORS.aisle },
  issuerName: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.inkSoft },
  premium: { fontFamily: FONTS.tagSemi, fontSize: 18 },
  cost: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.inkSoft },
  dash: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.inkSoft },
  detail: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink, marginTop: SPACE.xs },
  status: { fontFamily: FONTS.bodySemi, fontSize: 13, color: COLORS.markup },
  eligibility: { fontFamily: FONTS.body, fontSize: 12, lineHeight: 17, color: COLORS.inkSoft },
  empty: { fontFamily: FONTS.body, fontSize: 15, color: COLORS.inkSoft },
  footnote: { fontFamily: FONTS.body, fontSize: 12, lineHeight: 17, color: COLORS.inkSoft, padding: SPACE.m },
});
