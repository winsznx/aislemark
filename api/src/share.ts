import { marketStatus, type MarketStatus } from '../../shared/nyse';
import { type Coingecko, PlanError } from './coingecko';
import { issuerTerms, type IssuerTerms } from './issuers';
import type { Jupiter, JupiterQuote } from './jupiter';
import { type MintInfo, type SolanaRpc, uiAmount } from './solana';
import { USDC_DECIMALS } from './jupiter';
import {
  allInCostUsd,
  executablePrice,
  type Fill,
  type PerpTicker,
  perpIndexReference,
  premium,
  premiumLine,
  type ReferenceCheck,
  type ReferencePrice,
} from './premium';

export const ATTRIBUTION = 'Data by CoinGecko API';
export const QUOTE_SIZES_USD = [5, 50, 500] as const;
/** Base fee plus a typical priority fee for a Jupiter swap, in lamports. */
const TYPICAL_SWAP_LAMPORTS = 5_000 + 60_000;
const ONDO_ISSUER = 'ondo-tokenized-assets';

const TTL = {
  rwa: 60_000,
  perps: 60_000,
  onchain: 30_000,
  fx: 5 * 60_000,
  chart: 15 * 60_000,
  search: 6 * 3600_000,
};

interface RwaToken {
  id: string;
  symbol: string;
  name: string;
  platforms: Record<string, string>;
  issuer_details?: { id: string; name: string };
}

interface RwaResponse {
  id: string;
  symbol: string;
  name: string;
  image?: { small?: string; large?: string };
  tokens?: RwaToken[];
  tokenized_market_data?: {
    current_price: number | null;
    price_change_percentage_24h: number | null;
    price_change_percentage_30d_in_currency?: number | null;
    last_updated: string | null;
  };
  perps_market_data?: { volume_24h: number | null; open_interest_24h: number | null };
}

interface OnchainPool {
  id: string;
  type: string;
  attributes: {
    address: string;
    name: string;
    reserve_in_usd: string | null;
    transactions?: { h24?: { unique_traders?: number; buys?: number; sells?: number } };
  };
  relationships?: { dex?: { data?: { id: string } } };
}

interface OnchainToken {
  id: string;
  attributes: {
    address: string;
    symbol: string;
    decimals: number;
    price_usd: string | null;
    total_reserve_in_usd: string | null;
    volume_usd?: { h24?: string | null };
  };
  relationships?: { top_pools?: { data?: Array<{ id: string }> } };
}

interface OnchainTokensResponse {
  data: OnchainToken[];
  included?: OnchainPool[];
}

export interface Fx {
  usdcUsd: number;
  ngnPerUsd: number;
  solUsd: number;
  asOf: string;
}

export interface SizeCost {
  usd: number;
  tokensOut: number;
  executablePrice: number;
  premiumPct: number | null;
  allInCostUsd: number | null;
  priceImpactPct: number;
}

export type Tradability = 'tradable' | 'not-tradable' | 'no-route' | 'error';

export interface IssuerRow {
  coinId: string;
  symbol: string;
  issuerId: string;
  terms: IssuerTerms;
  mint: string;
  decimals: number | null;
  /** Token-2022 scaled UI multiplier applied to every amount on this row. */
  multiplier: number | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
  uniqueTraders24h: number | null;
  topPool: { address: string; name: string; dex: string | null } | null;
  jupiter: Tradability;
  jupiterNote: string | null;
  costs: SizeCost[];
}

export interface ShareView {
  rwa: {
    id: string;
    name: string;
    symbol: string;
    imageUrl: string | null;
    tokenizedPrice: number | null;
    change24hPct: number | null;
    change30dPct: number | null;
    perpsVolume24h: number | null;
    lastUpdated: string | null;
  };
  reference: ReferencePrice | null;
  /** Shown in place of a premium when sources disagree too much to trust either. */
  referenceWarning: string | null;
  market: MarketStatus;
  fx: Fx | null;
  issuers: IssuerRow[];
  best: { coinId: string; symbol: string; reason: string } | null;
  headline: string | null;
  attribution: string;
  stale: boolean;
  notes: string[];
}

function num(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function fmtUsd(n: number): string {
  return `$${n.toFixed(n < 10 ? 2 : n < 1000 ? 2 : 0)}`;
}

export class ShareService {
  private readonly quoteCache = new Map<string, { at: number; value: Promise<QuoteResult> }>();

  constructor(
    private readonly cg: Coingecko,
    private readonly jupiter: Jupiter,
    private readonly rpc: SolanaRpc,
  ) {}

  async fx(): Promise<{ fx: Fx; stale: boolean }> {
    const result = await this.cg.get<Record<string, Record<string, number>>>(
      '/simple/price?ids=usd-coin,solana&vs_currencies=usd,ngn&include_last_updated_at=true',
      TTL.fx,
    );
    const usdc = result.data['usd-coin'];
    const sol = result.data.solana;
    const usdcUsd = usdc?.usd ?? 1;
    const ngnPerUsdc = usdc?.ngn;
    if (!ngnPerUsdc || !sol?.usd) throw new Error('CoinGecko returned no NGN or SOL price');
    return {
      fx: {
        usdcUsd,
        ngnPerUsd: ngnPerUsdc / usdcUsd,
        solUsd: sol.usd,
        asOf: new Date((usdc?.last_updated_at ?? result.fetchedAt / 1000) * 1000).toISOString(),
      },
      stale: result.stale,
    };
  }

  async rwa(rwaId: string): Promise<{ data: RwaResponse; stale: boolean }> {
    const result = await this.cg.get<RwaResponse>(
      `/rwas/${encodeURIComponent(rwaId)}?tokens=true&tokenized_market_data=true&perps_market_data=true`,
      TTL.rwa,
    );
    return { data: result.data, stale: result.stale };
  }

  /** The perp-index reference, anchored to the tokenized price so mislabelled venues can't set it. */
  async reference(rwaId: string): Promise<ReferenceCheck & { stale: boolean }> {
    const [perps, rwa] = await Promise.all([
      this.cg.get<PerpTicker[]>(`/derivatives?rwa_ids=${encodeURIComponent(rwaId)}&contract_type=perpetual&per_page=100`, TTL.perps),
      this.rwa(rwaId),
    ]);
    const anchor = num(rwa.data.tokenized_market_data?.current_price);
    return { ...perpIndexReference(perps.data, rwaId, Date.now() / 1000, anchor), stale: perps.stale || rwa.stale };
  }

  async onchainTokens(mints: string[]): Promise<{ data: OnchainTokensResponse; stale: boolean }> {
    const result = await this.cg.get<OnchainTokensResponse>(
      `/onchain/networks/solana/tokens/multi/${mints.join(',')}?include=top_pools`,
      TTL.onchain,
    );
    return { data: result.data, stale: result.stale };
  }

  async view(rwaId: string): Promise<ShareView> {
    const notes: string[] = [];
    const [rwaResult, refResult, fxResult] = await Promise.all([
      this.rwa(rwaId),
      this.reference(rwaId).catch((error: unknown): ReferenceCheck & { stale: boolean } => {
        notes.push(`Perp index unavailable: ${(error as Error).message}`);
        return { reference: null, warning: null, droppedVenues: [], stale: false };
      }),
      this.fx().catch((error: unknown) => {
        notes.push(`Naira rate unavailable: ${(error as Error).message}`);
        return null;
      }),
    ]);
    const rwa = rwaResult.data;
    const solanaTokens = (rwa.tokens ?? []).filter((t) => t.platforms?.solana);

    let onchain: OnchainTokensResponse | null = null;
    let onchainStale = false;
    if (solanaTokens.length) {
      try {
        const result = await this.onchainTokens(solanaTokens.map((t) => t.platforms.solana!));
        onchain = result.data;
        if (this.cg.sourceFor('/onchain/') === 'geckoterminal') notes.push('Solana pool data from GeckoTerminal by CoinGecko (no CoinGecko key set)');
        onchainStale = result.stale;
      } catch (error) {
        notes.push(`Solana pool data unavailable: ${(error as Error).message}`);
      }
    }

    const usdcUsd = fxResult?.fx.usdcUsd ?? 1;
    const rows = await Promise.all(solanaTokens.map((token) => this.issuerRow(token, onchain, usdcUsd)));

    let reference = refResult.reference;
    if (refResult.droppedVenues.length) notes.push(`Perp venues left out of the reference: ${refResult.droppedVenues.join(', ')}`);
    if (!reference && !refResult.warning) {
      const ondo = rows.find((r) => r.issuerId === ONDO_ISSUER && r.priceUsd);
      if (ondo?.priceUsd) {
        reference = {
          source: 'ondo-24-5',
          price: ondo.priceUsd,
          asOf: new Date().toISOString(),
          venues: 1,
          label: 'Reference: Ondo 24/5 token price (no perp index for this share)',
        };
      } else if (rwa.tokenized_market_data?.current_price) {
        reference = {
          source: 'tokenized-aggregate',
          price: rwa.tokenized_market_data.current_price,
          asOf: rwa.tokenized_market_data.last_updated ?? new Date().toISOString(),
          venues: 1,
          label: 'Reference: average tokenized price across issuers (no perp index for this share)',
        };
      }
    }

    const networkFeeUsd = fxResult ? (TYPICAL_SWAP_LAMPORTS / 1e9) * fxResult.fx.solUsd : 0;
    for (const row of rows) {
      for (const cost of row.costs) {
        if (!reference) continue;
        const fill: Fill = { usdIn: cost.usd * usdcUsd, tokensOut: cost.tokensOut };
        cost.premiumPct = premium(fill, reference.price) * 100;
        cost.allInCostUsd = allInCostUsd(fill, reference.price, networkFeeUsd);
      }
    }

    const best = pickBest(rows, QUOTE_SIZES_USD[0]);
    const bestCost = best?.costs.find((c) => c.usd === QUOTE_SIZES_USD[0]);
    const market = marketStatus();
    let headline: string | null = null;
    if (reference && bestCost?.premiumPct != null) {
      const line = premiumLine(bestCost.premiumPct / 100);
      headline = market.open
        ? `${best!.symbol} is ${line}`
        : `Market closed: real share ${fmtUsd(reference.price)} ${reference.source === 'perp-index' ? 'on 24/7 perps' : 'by fallback'}. $${QUOTE_SIZES_USD[0]} of ${best!.symbol} costs ${fmtUsd(bestCost.executablePrice)} each (${bestCost.premiumPct >= 0 ? '+' : ''}${bestCost.premiumPct.toFixed(1)}%)`;
    }

    return {
      rwa: {
        id: rwa.id,
        name: rwa.name,
        symbol: rwa.symbol.toUpperCase(),
        imageUrl: rwa.image?.large ?? rwa.image?.small ?? null,
        tokenizedPrice: num(rwa.tokenized_market_data?.current_price),
        change24hPct: num(rwa.tokenized_market_data?.price_change_percentage_24h),
        change30dPct: num(rwa.tokenized_market_data?.price_change_percentage_30d_in_currency),
        perpsVolume24h: num(rwa.perps_market_data?.volume_24h),
        lastUpdated: rwa.tokenized_market_data?.last_updated ?? null,
      },
      reference,
      referenceWarning: refResult.warning,
      market,
      fx: fxResult?.fx ?? null,
      issuers: rows.sort(byCostThenLiquidity),
      best: best ? { coinId: best.coinId, symbol: best.symbol, reason: bestReason(best, rows, QUOTE_SIZES_USD[0]) } : null,
      headline,
      attribution: ATTRIBUTION,
      stale: rwaResult.stale || refResult.stale || onchainStale || Boolean(fxResult?.stale),
      notes,
    };
  }

  private async issuerRow(token: RwaToken, onchain: OnchainTokensResponse | null, usdcUsd: number): Promise<IssuerRow> {
    const mint = token.platforms.solana!;
    const info = onchain?.data.find((d) => d.attributes.address === mint) ?? null;
    const poolIds = new Set(info?.relationships?.top_pools?.data?.map((p) => p.id) ?? []);
    const pools = (onchain?.included ?? []).filter((p) => p.type === 'pool' && poolIds.has(p.id));
    const topPool = [...pools].sort((a, b) => (num(b.attributes.reserve_in_usd) ?? 0) - (num(a.attributes.reserve_in_usd) ?? 0))[0];
    const uniqueTraders = pools.reduce<number | null>((sum, p) => {
      const n = p.attributes.transactions?.h24?.unique_traders;
      return typeof n === 'number' ? (sum ?? 0) + n : sum;
    }, null);
    let mintError: string | null = null;
    const mintInfo: MintInfo | null = await this.rpc.mintInfo(mint).catch((error: unknown) => {
      mintError = error instanceof Error ? error.message : String(error);
      return null;
    });
    const decimals = mintInfo?.decimals ?? null;
    const issuerId = token.issuer_details?.id ?? 'unknown';

    const row: IssuerRow = {
      coinId: token.id,
      symbol: displaySymbol(token.symbol, issuerId),
      issuerId,
      terms: issuerTerms(issuerId, token.issuer_details?.name ?? 'Unknown issuer'),
      mint,
      decimals,
      multiplier: mintInfo?.multiplier ?? null,
      // Onchain prices are quoted per raw unit; holders see raw × multiplier, so divide to price what they hold.
      priceUsd: perHeldToken(num(info?.attributes.price_usd), mintInfo?.multiplier ?? null),
      liquidityUsd: info ? (num(info.attributes.total_reserve_in_usd) ?? pools.reduce((s, p) => s + (num(p.attributes.reserve_in_usd) ?? 0), 0)) : null,
      uniqueTraders24h: uniqueTraders,
      topPool: topPool
        ? { address: topPool.attributes.address, name: topPool.attributes.name, dex: topPool.relationships?.dex?.data?.id ?? null }
        : null,
      jupiter: 'error',
      jupiterNote: null,
      costs: [],
    };
    if (!mintInfo) {
      row.jupiterNote = `Could not read the token mint from Solana, so no quote (${mintError ?? 'unknown error'})`;
      return row;
    }

    for (const usd of QUOTE_SIZES_USD) {
      const result = await this.quote(mint, usd);
      if (!result.ok) {
        row.jupiter = result.reason;
        row.jupiterNote = result.message;
        break;
      }
      row.jupiter = 'tradable';
      const tokensOut = uiAmount(result.quote.outAmount, mintInfo);
      const fill: Fill = { usdIn: usd * usdcUsd, tokensOut };
      row.costs.push({
        usd,
        tokensOut,
        executablePrice: executablePrice(fill),
        premiumPct: null,
        allInCostUsd: null,
        priceImpactPct: (num(result.quote.priceImpactPct) ?? 0) * 100,
      });
    }
    return row;
  }

  /** Jupiter quotes, cached 20 s per mint and size so a busy share screen costs one quote per window. */
  quote(mint: string, usd: number): Promise<QuoteResult> {
    const key = `${mint}:${usd}`;
    const hit = this.quoteCache.get(key);
    if (hit && Date.now() - hit.at < 20_000) return hit.value;
    const value = this.jupiter.quoteUsdcTo(mint, usd);
    this.quoteCache.set(key, { at: Date.now(), value });
    return value;
  }

  /** The 30-day tokenized price series, from the RWA chart on paid plans or the leading issuer token otherwise. */
  async chart(rwaId: string, days: number): Promise<{ points: Array<[number, number]>; series: string; stale: boolean; attribution: string }> {
    const rwaChart = `/rwas/${encodeURIComponent(rwaId)}/market_chart?days=${days}`;
    if (this.cg.supports(rwaChart)) {
      try {
        const result = await this.cg.get<{ tokenized_prices: Array<[number, number]> }>(rwaChart, TTL.chart);
        return { points: result.data.tokenized_prices, series: 'Tokenized price, all issuers', stale: result.stale, attribution: ATTRIBUTION };
      } catch (error) {
        if (!(error instanceof PlanError)) throw error;
      }
    }
    const { data } = await this.rwa(rwaId);
    const token = (data.tokens ?? []).find((t) => t.platforms?.solana && t.issuer_details?.id === 'xstocks-ecosystem') ??
      (data.tokens ?? []).find((t) => t.platforms?.solana);
    if (!token) return { points: [], series: 'No Solana token to chart', stale: false, attribution: ATTRIBUTION };
    const result = await this.cg.get<{ prices: Array<[number, number]> }>(
      `/coins/${encodeURIComponent(token.id)}/market_chart?vs_currency=usd&days=${days}`,
      TTL.chart,
    );
    return { points: result.data.prices, series: `${displaySymbol(token.symbol, token.issuer_details?.id ?? '')} price`, stale: result.stale, attribution: ATTRIBUTION };
  }

  /** Live onchain prices for the share screen's 20-second refresh. */
  async livePrices(mints: string[]): Promise<{ prices: Record<string, number | null>; stale: boolean; fetchedAt: number; source: 'coingecko' | 'geckoterminal' }> {
    const result = await this.cg.get<{ data: { attributes: { token_prices: Record<string, string | null> } } }>(
      `/onchain/simple/networks/solana/token_price/${mints.join(',')}`,
      15_000,
    );
    const infos = await Promise.all(mints.map((m) => this.rpc.mintInfo(m).catch(() => null)));
    const prices: Record<string, number | null> = {};
    mints.forEach((mint, i) => {
      const raw = num(result.data.data.attributes.token_prices[mint] ?? result.data.data.attributes.token_prices[mint.toLowerCase()]);
      prices[mint] = perHeldToken(raw, infos[i]?.multiplier ?? null);
    });
    return { prices, stale: result.stale, fetchedAt: result.fetchedAt, source: this.cg.sourceFor('/onchain/simple') };
  }
}

type QuoteResult = Awaited<ReturnType<Jupiter['quoteUsdcTo']>>;

export function perHeldToken(rawUnitPrice: number | null, multiplier: number | null): number | null {
  if (rawUnitPrice === null) return null;
  return multiplier ? rawUnitPrice / multiplier : rawUnitPrice;
}

/** Issuers' own casing: KOx for xStocks, KOon for Ondo, plain tickers otherwise. */
export function displaySymbol(symbol: string, issuerId: string): string {
  const upper = symbol.toUpperCase();
  if (issuerId === 'xstocks-ecosystem' && upper.endsWith('X')) return `${upper.slice(0, -1)}x`;
  if (issuerId === ONDO_ISSUER && upper.endsWith('ON')) return `${upper.slice(0, -2)}on`;
  return upper;
}

function costAt(row: IssuerRow, usd: number): SizeCost | undefined {
  return row.costs.find((c) => c.usd === usd);
}

function byCostThenLiquidity(a: IssuerRow, b: IssuerRow): number {
  const ca = costAt(a, QUOTE_SIZES_USD[0])?.allInCostUsd;
  const cb = costAt(b, QUOTE_SIZES_USD[0])?.allInCostUsd;
  if (ca != null && cb != null) return ca - cb;
  if (ca != null) return -1;
  if (cb != null) return 1;
  return (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0);
}

export function pickBest(rows: IssuerRow[], usd: number): IssuerRow | null {
  const tradable = rows.filter((r) => r.jupiter === 'tradable' && costAt(r, usd));
  if (!tradable.length) return null;
  return tradable.reduce((best, row) => {
    const a = costAt(best, usd)!;
    const b = costAt(row, usd)!;
    const ca = a.allInCostUsd ?? a.executablePrice;
    const cb = b.allInCostUsd ?? b.executablePrice;
    return cb < ca ? row : best;
  });
}

export function bestReason(best: IssuerRow, rows: IssuerRow[], usd: number): string {
  const mine = costAt(best, usd);
  const others = rows.filter((r) => r !== best && r.jupiter === 'tradable' && costAt(r, usd)?.allInCostUsd != null);
  const blocked = rows.filter((r) => r.jupiter !== 'tradable').map((r) => r.symbol);
  const parts: string[] = [];
  if (mine?.allInCostUsd != null && others.length) {
    const next = others.sort((a, b) => costAt(a, usd)!.allInCostUsd! - costAt(b, usd)!.allInCostUsd!)[0]!;
    const saving = costAt(next, usd)!.allInCostUsd! - mine.allInCostUsd;
    parts.push(`${best.symbol} costs ${fmtUsd(Math.max(saving, 0))} less than ${next.symbol} for $${usd}`);
  } else if (mine?.allInCostUsd != null) {
    parts.push(`${best.symbol} is the only issuer with a Jupiter route right now`);
  } else {
    parts.push(`${best.symbol} gives the most tokens for $${usd}`);
  }
  if (blocked.length) parts.push(`${blocked.join(', ')} can't be bought through Jupiter`);
  return parts.join('. ');
}

export type { JupiterQuote };
export { USDC_DECIMALS };
