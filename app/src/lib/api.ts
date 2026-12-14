import type { MarketStatus } from '../../../shared/nyse';
import { API_BASE_URL } from './config';

// Response shapes of the Aislemark API (api/src/app.ts and api/src/share.ts).

export type Listing = 'us' | 'non-us' | 'private';

export interface OwnerView {
  id: string;
  name: string;
  ticker: string | null;
  rwaId: string | null;
  listed: Listing;
  brandListUrl: string | null;
}

export interface Verdict {
  kind: 'matched' | 'unlisted-owner' | 'unknown-brand';
  message: string;
}

export interface Product {
  barcode: string;
  name: string | null;
  brands: string[];
  brandOwner: string | null;
  imageUrl: string | null;
  quantity: string | null;
  source: 'open-food-facts' | 'open-beauty-facts' | 'open-products-facts';
  sourceUrl: string;
}

export interface BarcodeResult {
  barcode: string;
  product: Product | null;
  match: { brand: string | null; verified: boolean | null; matchedOn: string; owner: OwnerView } | null;
  verdict: Verdict;
}

export interface SearchResult {
  brands: Array<{ brand: string | null; owner: OwnerView; verdict: Verdict }>;
  rwas: Array<{ id: string; name: string; symbol: string }>;
  rwaError: string | null;
}

export interface ReferencePrice {
  source: 'perp-index' | 'ondo-24-5' | 'tokenized-aggregate';
  price: number;
  asOf: string;
  venues: number;
  label: string;
}

export interface SizeCost {
  usd: number;
  tokensOut: number;
  executablePrice: number;
  premiumPct: number | null;
  allInCostUsd: number | null;
  priceImpactPct: number;
}

export interface IssuerRow {
  coinId: string;
  symbol: string;
  issuerId: string;
  terms: { name: string; termsUrl: string; eligibility: string };
  mint: string;
  decimals: number | null;
  multiplier: number | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
  uniqueTraders24h: number | null;
  topPool: { address: string; name: string; dex: string | null } | null;
  jupiter: 'tradable' | 'not-tradable' | 'no-route' | 'error';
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
  referenceWarning: string | null;
  market: MarketStatus;
  fx: { usdcUsd: number; ngnPerUsd: number; solUsd: number; asOf: string } | null;
  issuers: IssuerRow[];
  best: { coinId: string; symbol: string; reason: string } | null;
  headline: string | null;
  attribution: string;
  stale: boolean;
  notes: string[];
  owner: OwnerView | null;
}

export interface Chart {
  points: Array<[number, number]>;
  series: string;
  stale: boolean;
}

export interface Quote {
  mint: string;
  usd: number;
  tokensOut: number;
  minTokensOut: number;
  executablePrice: number;
  reference: ReferencePrice | null;
  referenceWarning: string | null;
  premiumPct: number | null;
  premiumLine: string | null;
  priceImpactPct: number;
  route: string[];
  ngn: number | null;
}

export interface SwapBuild {
  swapTransaction: string;
  lastValidBlockHeight: number;
  tokensOut: number;
  minTokensOut: number;
}

export interface Receipt {
  signature: string;
  status: 'confirmed' | 'failed' | 'not-found';
  slot: number | null;
  blockTime: string | null;
  feeSol: number | null;
  usdcPaid: number | null;
  tokensReceived: number | null;
  error: string | null;
  paidPerToken: number | null;
  reference: ReferencePrice | null;
  premiumPct: number | null;
  solscanUrl: string;
}

export interface Holdings {
  owner: string;
  holdings: Array<{ mint: string; amount: number; priceUsd: number | null; valueUsd: number | null }>;
  usdc: number;
  source: string;
  stale: boolean;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason: string | null,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: { accept: 'application/json', 'content-type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError('No connection to Aislemark. Check your data or Wi-Fi and try again.', 0, 'offline');
  }
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(`Aislemark answered ${response.status} with something unreadable.`, response.status, null);
  }
  if (!response.ok) {
    const err = body as { error?: string; reason?: string } | null;
    const message =
      response.status === 429
        ? 'CoinGecko is rate-limiting us. Try again in a minute.'
        : (err?.error ?? `Aislemark answered ${response.status}.`);
    throw new ApiError(message, response.status, err?.reason ?? null);
  }
  return body as T;
}

export const api = {
  barcode: (code: string) => request<BarcodeResult>(`/barcode/${encodeURIComponent(code)}`),
  search: (q: string) => request<SearchResult>(`/search?q=${encodeURIComponent(q)}`),
  share: (rwaId: string) => request<ShareView>(`/share/${encodeURIComponent(rwaId)}`),
  chart: (rwaId: string, days = 30) => request<Chart>(`/share/${encodeURIComponent(rwaId)}/chart?days=${days}`),
  prices: (mints: string[]) => request<{ prices: Record<string, number | null>; stale: boolean; fetchedAt: number }>(`/prices?mints=${mints.join(',')}`),
  quote: (mint: string, rwaId: string, usd: number) =>
    request<Quote>(`/quote?mint=${mint}&rwaId=${encodeURIComponent(rwaId)}&usd=${usd}`),
  swap: (mint: string, usd: number, owner: string) =>
    request<SwapBuild>('/swap', { method: 'POST', body: JSON.stringify({ mint, usd, owner }) }),
  receipt: (signature: string, owner: string, mint: string, rwaId: string) =>
    request<Receipt>(`/receipt/${signature}?owner=${owner}&mint=${mint}&rwaId=${encodeURIComponent(rwaId)}`),
  aisle: (owner: string, mints: string[]) => request<Holdings>(`/aisle/${owner}?mints=${mints.join(',')}`),
  market: () => request<MarketStatus>('/market'),
};
