export interface PerpTicker {
  market: string;
  index: number | null;
  last_traded_at: number | null;
  rwa_id: string | null;
  contract_type?: string;
}

export type ReferenceSource = 'perp-index' | 'ondo-24-5' | 'tokenized-aggregate';

export interface ReferencePrice {
  source: ReferenceSource;
  price: number;
  /** UTC ISO time the reference was last updated upstream. */
  asOf: string;
  /** Venues behind the number; 1 for single-source fallbacks. */
  venues: number;
  /** Plain label shown under the premium line. */
  label: string;
}

const OUTLIER_BAND = 0.03;
const MAX_TICKER_AGE_S = 6 * 3600;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export interface ReferenceCheck {
  reference: ReferencePrice | null;
  /** Set when perp venues exist but none agree with the tokenized price, so no reference is trusted from them. */
  warning: string | null;
  droppedVenues: string[];
}

const ANCHOR_BAND = 0.08;

/**
 * The underlying share's price from perp index values across venues. Venues more than 8% from the
 * tokenized price are dropped first: CoinGecko maps some perps to the wrong asset (KuCoin's CLUSDTM,
 * WTI crude, is tagged colgate-palmolive). The rest are trimmed to 3% around their median.
 */
export function perpIndexReference(tickers: PerpTicker[], rwaId: string, nowS: number, anchorPrice: number | null = null): ReferenceCheck {
  const fresh = tickers.filter(
    (t) =>
      t.rwa_id === rwaId &&
      (t.contract_type === undefined || t.contract_type === 'perpetual') &&
      typeof t.index === 'number' &&
      t.index > 0 &&
      typeof t.last_traded_at === 'number' &&
      nowS - t.last_traded_at < MAX_TICKER_AGE_S,
  ) as Array<PerpTicker & { index: number; last_traded_at: number }>;
  if (fresh.length === 0) return { reference: null, warning: null, droppedVenues: [] };

  const anchored = anchorPrice && anchorPrice > 0 ? fresh.filter((t) => Math.abs(t.index / anchorPrice - 1) <= ANCHOR_BAND) : fresh;
  const droppedByAnchor = fresh.filter((t) => !anchored.includes(t)).map((t) => t.market);
  if (anchored.length === 0) {
    const m = median(fresh.map((t) => t.index));
    const gap = Math.abs(m / anchorPrice! - 1) * 100;
    return {
      reference: null,
      warning: `The perp index (${m.toFixed(2)}, ${fresh.length} venue${fresh.length === 1 ? '' : 's'}) and the tokenized price (${anchorPrice!.toFixed(2)}) disagree by ${gap.toFixed(0)}%, so neither is used as the real share price.`,
      droppedVenues: droppedByAnchor,
    };
  }
  const first = median(anchored.map((t) => t.index));
  const kept = anchored.filter((t) => Math.abs(t.index / first - 1) <= OUTLIER_BAND);
  const usable = kept.length ? kept : anchored;
  const asOfS = Math.max(...usable.map((t) => t.last_traded_at));
  return {
    reference: {
      source: 'perp-index',
      price: median(usable.map((t) => t.index)),
      asOf: new Date(asOfS * 1000).toISOString(),
      venues: usable.length,
      label: `Real share: median perp index across ${usable.length} venue${usable.length === 1 ? '' : 's'}`,
    },
    warning: null,
    droppedVenues: [...droppedByAnchor, ...anchored.filter((t) => !usable.includes(t)).map((t) => t.market)],
  };
}

export interface Fill {
  /** USD paid, in USDC at its live USD price. */
  usdIn: number;
  /** Tokens received for that amount. */
  tokensOut: number;
}

/** Price paid per token at this size, in USD. */
export function executablePrice(fill: Fill): number {
  return fill.usdIn / fill.tokensOut;
}

/** premium = executable price ÷ reference − 1. Positive means paying above the real share. */
export function premium(fill: Fill, reference: number): number {
  return executablePrice(fill) / reference - 1;
}

/** USD lost against the real share at this size, plus the network charge. */
export function allInCostUsd(fill: Fill, reference: number, networkFeeUsd: number): number {
  return fill.usdIn - fill.tokensOut * reference + networkFeeUsd;
}

/** "0.4% above the real share", "0.2% below the real share", "at the real share". */
export function premiumLine(p: number): string {
  const pct = Math.abs(p * 100);
  if (pct < 0.05) return 'at the real share';
  return `${pct.toFixed(pct < 10 ? 1 : 0)}% ${p > 0 ? 'above' : 'below'} the real share`;
}
