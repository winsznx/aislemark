import { describe, expect, test } from 'bun:test';
import { compactUsd, dexName, formatSol, isTypedBarcode, naira, pct, poolLine, statusLine, usd } from '../src/lib/format';

describe('money', () => {
  test('usd keeps cents above a dollar and more digits below', () => {
    expect(usd(94.632)).toBe('$94.63');
    expect(usd(0.0068)).toBe('$0.0068');
    expect(usd(0.039)).toBe('$0.039');
    expect(usd(12_500)).toBe('$12,500');
  });

  test('compactUsd for pool liquidity', () => {
    expect(compactUsd(112_300)).toBe('$112.3k');
    expect(compactUsd(2_400_000)).toBe('$2.4M');
    expect(compactUsd(640)).toBe('$640');
  });

  test('naira rounds to whole naira', () => {
    expect(naira(129_790.6)).toBe('₦129,791');
  });

  test('pct is signed', () => {
    expect(pct(0.1)).toBe('+0.1%');
    expect(pct(-0.204, 2)).toBe('-0.20%');
  });

  test('formatSol from lamports', () => {
    expect(formatSol(5_000n)).toBe('0.000005 SOL');
    expect(formatSol(2_000_000_000n)).toBe('2 SOL');
  });
});

describe('typed barcode', () => {
  test('8 to 14 digits is a barcode', () => {
    expect(isTypedBarcode('5449000297280')).toBe(true);
    expect(isTypedBarcode('96385074')).toBe(true);
  });

  test('brand names and short or long numbers are searches', () => {
    expect(isTypedBarcode('Coca-Cola')).toBe(false);
    expect(isTypedBarcode('1234567')).toBe(false);
    expect(isTypedBarcode('123456789012345')).toBe(false);
    expect(isTypedBarcode(' 5449000297280')).toBe(false);
  });
});

describe('issuer rows', () => {
  test('dexName reads GeckoTerminal ids', () => {
    expect(dexName('orca')).toBe('Orca');
    expect(dexName('raydium-clmm')).toBe('Raydium CLMM');
    expect(dexName('meteora-dlmm')).toBe('Meteora DLMM');
  });

  test('poolLine with a pool', () => {
    const row = { liquidityUsd: 112_300, uniqueTraders24h: 104, topPool: { address: 'x', name: 'KOx / USDC', dex: 'orca' } };
    expect(poolLine(row)).toBe('Pool liquidity $112.3k, 104 traders in 24h on Orca');
  });

  test('poolLine says when CoinGecko tracks no pool', () => {
    expect(poolLine({ liquidityUsd: null, uniqueTraders24h: null, topPool: null })).toBe('No Solana pool tracked by CoinGecko');
  });

  test('statusLine explains why a row has no quote', () => {
    expect(statusLine({ jupiter: 'tradable', jupiterNote: null })).toBeNull();
    expect(statusLine({ jupiter: 'not-tradable', jupiterNote: null })).toBe("Can't be bought through Jupiter");
    expect(statusLine({ jupiter: 'no-route', jupiterNote: null })).toBe('No Jupiter route from USDC right now');
    expect(statusLine({ jupiter: 'error', jupiterNote: 'timeout' })).toBe('No quote: timeout');
  });
});
