import type { Store } from './db';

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

interface OffResponse {
  status: number;
  product?: {
    product_name?: string;
    product_name_en?: string;
    generic_name?: string;
    brands?: string;
    brands_tags?: string[];
    brand_owner?: string;
    brand_owner_imported?: string;
    image_front_url?: string;
    image_url?: string;
    quantity?: string;
  };
}

const SOURCES = [
  { source: 'open-food-facts', host: 'world.openfoodfacts.org' },
  { source: 'open-beauty-facts', host: 'world.openbeautyfacts.org' },
  { source: 'open-products-facts', host: 'world.openproductsfacts.org' },
] as const;

const FIELDS = 'product_name,product_name_en,generic_name,brands,brands_tags,brand_owner,brand_owner_imported,image_front_url,image_url,quantity';
const USER_AGENT = 'Aislemark/1.0 (Solana hackathon app; barcode to listed company)';
const FOUND_TTL_MS = 7 * 24 * 3600_000;
const MISSING_TTL_MS = 6 * 3600_000;

export function normalizeBarcode(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 14) return null;
  return digits;
}

function brandList(raw: OffResponse['product']): string[] {
  const fromField = (raw?.brands ?? '').split(',').map((b) => b.trim()).filter(Boolean);
  const fromTags = (raw?.brands_tags ?? []).map((t) => t.replace(/^xx:/, '').replace(/-/g, ' ').trim()).filter(Boolean);
  return [...new Set([...fromField, ...fromTags])];
}

const RETRY_DELAYS_MS = [600, 1800];

/** Open Facts throttles bursts with 429 and 503; those are retried, a 404 means the product is unknown. */
async function lookupOne(barcode: string, host: string): Promise<OffResponse | null> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`https://${host}/api/v2/product/${barcode}.json?fields=${FIELDS}`, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 404) return { status: 0 };
    if (response.ok) return (await response.json()) as OffResponse;
    const retryable = response.status === 429 || response.status >= 500;
    const delay = RETRY_DELAYS_MS[attempt];
    if (!retryable || delay === undefined) throw new Error(`${host} answered ${response.status}`);
    await Bun.sleep(delay);
  }
}

/** Looks a barcode up across the Open Facts databases, food first. Null when none knows it. */
export async function findProduct(store: Store, barcode: string): Promise<Product | null> {
  const key = `off:${barcode}`;
  const cached = store.readCache(key);
  if (cached) {
    const age = Date.now() - cached.fetchedAt;
    const parsed = JSON.parse(cached.body) as Product | null;
    if ((parsed && age < FOUND_TTL_MS) || (!parsed && age < MISSING_TTL_MS)) return parsed;
  }

  let lastError: unknown = null;
  for (const { source, host } of SOURCES) {
    try {
      const body = await lookupOne(barcode, host);
      if (body?.status === 1 && body.product) {
        const p = body.product;
        const product: Product = {
          barcode,
          name: p.product_name || p.product_name_en || p.generic_name || null,
          brands: brandList(p),
          brandOwner: p.brand_owner || p.brand_owner_imported || null,
          imageUrl: p.image_front_url || p.image_url || null,
          quantity: p.quantity || null,
          source,
          sourceUrl: `https://${host}/product/${barcode}`,
        };
        store.writeCache(key, JSON.stringify(product), Date.now());
        return product;
      }
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError) throw lastError;
  store.writeCache(key, 'null', Date.now());
  return null;
}
