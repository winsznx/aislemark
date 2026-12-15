import type { IssuerRow } from './api';

const LAMPORTS_PER_SOL = 1_000_000_000;
const TYPED_BARCODE = /^\d{8,14}$/;
const DEX_ACRONYMS = new Set(['amm', 'clmm', 'cpmm', 'dlmm', 'v2', 'v3']);

/** Signed percentage with a fixed number of decimals: "+1.3%", "-0.4%". */
export function pct(value: number, decimals = 1): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(decimals)}%`;
}

export function usd(value: number): string {
  if (value >= 1000) return `$${value.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  if (value >= 1) return `$${value.toFixed(2)}`;
  return `$${value.toFixed(value >= 0.01 ? 3 : 4)}`;
}

export function naira(value: number): string {
  return `₦${Math.round(value).toLocaleString('en-US')}`;
}

export function compactUsd(value: number): string {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}k`;
  return `$${value.toFixed(0)}`;
}

export function formatSol(lamports: bigint): string {
  return `${(Number(lamports) / LAMPORTS_PER_SOL).toLocaleString('en-US', { maximumFractionDigits: 6 })} SOL`;
}

/** A typed search that is all digits and EAN-8 to GTIN-14 long goes to the barcode lookup. */
export function isTypedBarcode(text: string): boolean {
  return TYPED_BARCODE.test(text);
}

/** GeckoTerminal dex ids ("orca", "raydium-clmm") as people read them ("Orca", "Raydium CLMM"). */
export function dexName(id: string): string {
  return id
    .split('-')
    .map((word) => (DEX_ACRONYMS.has(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ');
}

export function poolLine(row: Pick<IssuerRow, 'topPool' | 'liquidityUsd' | 'uniqueTraders24h'>): string {
  if (!row.topPool && !row.liquidityUsd) return 'No Solana pool tracked by CoinGecko';
  const parts = [row.liquidityUsd != null ? `Pool liquidity ${compactUsd(row.liquidityUsd)}` : 'Pool liquidity unknown'];
  if (row.uniqueTraders24h != null) parts.push(`${row.uniqueTraders24h} traders in 24h`);
  const line = parts.join(', ');
  return row.topPool?.dex ? `${line} on ${dexName(row.topPool.dex)}` : line;
}

export function statusLine(row: Pick<IssuerRow, 'jupiter' | 'jupiterNote'>): string | null {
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
