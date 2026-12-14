import { describe, expect, test } from 'bun:test';
import { matchProduct, searchBrands } from '../src/brands';

describe('brand matching', () => {
  test('Open Food Facts legal-entity brand still finds Coca-Cola', () => {
    const m = matchProduct({ brands: ['COCA-COLA SERVICES SA/NV'], brandOwner: null, productName: 'Coca-Cola Original' });
    expect(m?.owner.ticker).toBe('KO');
  });

  test('a product name mentioning apple does not match Apple when the pack names its brand', () => {
    expect(matchProduct({ brands: ['Bragg'], brandOwner: null, productName: 'Apple Cider Vinegar' })).toBeNull();
    expect(matchProduct({ brands: ['Rite foods limited'], brandOwner: null, productName: 'Bigi Apple' })).toBeNull();
  });

  test('product name is used when no brand is listed', () => {
    expect(matchProduct({ brands: [], brandOwner: null, productName: 'Nestle Milo Sachet' })?.owner.id).toBe('nestle');
  });

  test('Nigerian staples resolve to their real owners', () => {
    expect(matchProduct({ brands: ['indomie'], brandOwner: null, productName: null })?.owner.listed).toBe('non-us');
    expect(matchProduct({ brands: ['Peak'], brandOwner: null, productName: null })?.owner.listed).toBe('private');
    expect(matchProduct({ brands: ['Pepsi'], brandOwner: null, productName: null })?.owner.ticker).toBe('PEP');
  });

  test('search puts the exact brand first', () => {
    expect(searchBrands('sprite')[0]?.brand?.brand).toBe('Sprite');
    expect(searchBrands('oral-b')[0]?.owner.ticker).toBe('PG');
  });
});
