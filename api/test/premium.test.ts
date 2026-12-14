import { describe, expect, test } from 'bun:test';
import { allInCostUsd, perpIndexReference, premium, premiumLine } from '../src/premium';
import { effectiveMultiplier, uiAmount } from '../src/solana';

const NOW = 1_797_216_100;

describe('perp index reference', () => {
  test('median of fresh venues, dropping an outlier', () => {
    const ref = perpIndexReference(
      [
        { market: 'a', index: 94.6, last_traded_at: NOW - 60, rwa_id: 'coca-cola', contract_type: 'perpetual' },
        { market: 'b', index: 94.62, last_traded_at: NOW - 30, rwa_id: 'coca-cola', contract_type: 'perpetual' },
        { market: 'c', index: 94.66, last_traded_at: NOW - 90, rwa_id: 'coca-cola', contract_type: 'perpetual' },
        { market: 'd', index: 120, last_traded_at: NOW - 10, rwa_id: 'coca-cola', contract_type: 'perpetual' },
      ],
      'coca-cola',
      NOW,
    );
    expect(ref.reference?.venues).toBe(3);
    expect(ref.reference?.price).toBeCloseTo(94.62, 6);
    expect(ref.reference?.source).toBe('perp-index');
    expect(ref.droppedVenues).toEqual(['d']);
  });

  test('ignores null indexes, other assets and stale venues', () => {
    expect(
      perpIndexReference(
        [
          { market: 'a', index: null, last_traded_at: NOW, rwa_id: 'coca-cola' },
          { market: 'b', index: 50, last_traded_at: NOW, rwa_id: 'pepsico' },
          { market: 'c', index: 94, last_traded_at: NOW - 7 * 3600, rwa_id: 'coca-cola' },
        ],
        'coca-cola',
        NOW,
      ).reference,
    ).toBeNull();
  });

  test('drops a mislabelled venue far from the tokenized price (crude oil tagged as Colgate)', () => {
    const ref = perpIndexReference(
      [
        { market: 'KuCoin Futures', index: 77.05, last_traded_at: NOW, rwa_id: 'colgate-palmolive' },
        { market: 'MEXC (Futures)', index: 96.74, last_traded_at: NOW, rwa_id: 'colgate-palmolive' },
      ],
      'colgate-palmolive',
      NOW,
      100.03,
    );
    expect(ref.reference?.price).toBeCloseTo(96.74, 6);
    expect(ref.droppedVenues).toEqual(['KuCoin Futures']);
  });

  test('warns instead of pricing when every venue disagrees with the tokenized price', () => {
    const ref = perpIndexReference([{ market: 'MEXC (Futures)', index: 64.91, last_traded_at: NOW, rwa_id: 'mdlz' }], 'mdlz', NOW, 57.81);
    expect(ref.reference).toBeNull();
    expect(ref.warning).toContain('disagree by 12%');
  });
});

describe('premium math', () => {
  test('KOx at $5: raw Jupiter output scaled by the mint multiplier', () => {
    const tokens = uiAmount('5136286', { decimals: 8, multiplier: 1.026514364839541 });
    const p = premium({ usdIn: 5, tokensOut: tokens }, 94.62);
    expect(tokens).toBeCloseTo(0.0527247, 6);
    expect(p * 100).toBeCloseTo(0.22, 1);
    expect(premiumLine(p)).toBe('0.2% above the real share');
  });

  test('all-in cost counts the gap to the real share plus the network charge', () => {
    expect(allInCostUsd({ usdIn: 5, tokensOut: 0.05 }, 99, 0.01)).toBeCloseTo(0.06, 6);
  });

  test('premium line wording', () => {
    expect(premiumLine(-0.002)).toBe('0.2% below the real share');
    expect(premiumLine(0.0001)).toBe('at the real share');
  });

  test('scaled UI multiplier switches at its effective time', () => {
    const config = { multiplier: '1.02', newMultiplier: '1.03', newMultiplierEffectiveTimestamp: 100 };
    expect(effectiveMultiplier(config, 99)).toBe(1.02);
    expect(effectiveMultiplier(config, 100)).toBe(1.03);
    expect(effectiveMultiplier(undefined, 100)).toBe(1);
  });
});
