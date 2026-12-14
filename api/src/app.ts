import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { marketStatus } from '../../shared/nyse';
import { aisleHoldings } from './aisle';
import ASSET_LINKS from './assetlinks.json';
import { BRAND_TABLE_STATS, type BrandMatch, matchProduct, type Owner, ownerByRwaId, searchBrands } from './brands';
import { type Coingecko, PlanError, UpstreamError } from './coingecko';
import type { Store } from './db';
import type { Jupiter } from './jupiter';
import { premium, premiumLine } from './premium';
import { findProduct, normalizeBarcode, type Product } from './products';
import { ATTRIBUTION, type ShareService } from './share';
import { isAddress, isSignature, type SolanaRpc, uiAmount } from './solana';

export interface Deps {
  store: Store;
  cg: Coingecko;
  jupiter: Jupiter;
  rpc: SolanaRpc;
  share: ShareService;
}

const MIN_BUY_USD = 1;
const MAX_BUY_USD = 100;

interface OwnerView {
  id: string;
  name: string;
  ticker: string | null;
  rwaId: string | null;
  listed: Owner['listed'];
  brandListUrl: string | null;
}

interface Verdict {
  /** matched: a US-listed owner with a CoinGecko RWA; unlisted-owner: we know the owner and it has no US listing or token. */
  kind: 'matched' | 'unlisted-owner' | 'unknown-brand';
  message: string;
}

function ownerView(owner: Owner): OwnerView {
  return { id: owner.id, name: owner.name, ticker: owner.ticker, rwaId: owner.rwaId, listed: owner.listed, brandListUrl: owner.brandListUrl };
}

function verdictFor(match: BrandMatch | null): Verdict {
  if (!match) return { kind: 'unknown-brand', message: "We don't know who owns this brand yet. Search the company by name." };
  const { owner } = match;
  if (owner.listed === 'us' && owner.rwaId) {
    return { kind: 'matched', message: `${owner.name} trades in New York as ${owner.ticker}.` };
  }
  if (owner.listed === 'us') {
    return { kind: 'unlisted-owner', message: `${owner.name} trades in New York as ${owner.ticker}, but no tokenized version is tracked on CoinGecko yet.` };
  }
  if (owner.listed === 'private') {
    return { kind: 'unlisted-owner', message: `${owner.name} is privately owned. There is no share to buy.` };
  }
  return { kind: 'unlisted-owner', message: `${owner.name} isn't listed in the US, so there is no tokenized share on Solana.` };
}

function errorStatus(error: unknown): 429 | 502 | 503 {
  if (error instanceof UpstreamError && error.status === 429) return 429;
  if (error instanceof PlanError) return 503;
  return 502;
}

export function createApp(deps: Deps): Hono {
  const { store, cg, jupiter, rpc, share } = deps;
  const app = new Hono();

  app.use('*', cors());

  app.onError((error, c) => {
    console.error(error);
    return c.json({ error: error.message }, errorStatus(error));
  });

  app.get('/health', (c) =>
    c.json({ ok: true, coingeckoPlan: cg.plan, brandTable: BRAND_TABLE_STATS, scans: store.scanStats(), market: marketStatus() }),
  );

  app.get('/market', (c) => c.json(marketStatus()));

  // Wallets verify the app against this document and accept only an exact `application/json` type.
  app.get('/.well-known/assetlinks.json', (c) =>
    c.body(JSON.stringify(ASSET_LINKS), 200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }),
  );

  app.get('/barcode/:code', async (c) => {
    const barcode = normalizeBarcode(c.req.param('code'));
    if (!barcode) return c.json({ error: 'A barcode has 8 to 14 digits' }, 400);
    let product: Product | null;
    try {
      product = await findProduct(store, barcode);
    } catch (error) {
      store.logScan({ barcode, query: null, productName: null, brand: null, ownerId: null, rwaId: null, outcome: 'error', source: null });
      return c.json({ error: `Product databases are unreachable: ${(error as Error).message}` }, 502);
    }
    if (!product) {
      store.logScan({ barcode, query: null, productName: null, brand: null, ownerId: null, rwaId: null, outcome: 'not-found', source: null });
      return c.json({ barcode, product: null, match: null, verdict: { kind: 'unknown-brand', message: 'This barcode is not in Open Food Facts or Open Beauty Facts yet. Search the brand by name.' } });
    }
    const match = matchProduct({ brands: product.brands, brandOwner: product.brandOwner, productName: product.name });
    const verdict = verdictFor(match);
    store.logScan({
      barcode,
      query: null,
      productName: product.name,
      brand: match?.brand?.brand ?? product.brands[0] ?? null,
      ownerId: match?.owner.id ?? null,
      rwaId: match?.owner.rwaId ?? null,
      outcome: verdict.kind,
      source: product.source,
    });
    return c.json({
      barcode,
      product,
      match: match ? { brand: match.brand?.brand ?? null, verified: match.brand?.verified ?? null, matchedOn: match.matchedOn, owner: ownerView(match.owner) } : null,
      verdict,
    });
  });

  app.get('/search', async (c) => {
    const q = (c.req.query('q') ?? '').trim();
    if (q.length < 2) return c.json({ brands: [], rwas: [] });
    const brands = searchBrands(q).map((m) => ({
      brand: m.brand?.brand ?? null,
      owner: ownerView(m.owner),
      verdict: verdictFor(m),
    }));
    let rwas: Array<{ id: string; name: string; symbol: string }> = [];
    let rwaError: string | null = null;
    try {
      const result = await cg.get<{ rwas?: Array<{ id: string; name: string; symbol: string; asset_type: string }> }>(
        `/search?query=${encodeURIComponent(q)}`,
        6 * 3600_000,
      );
      rwas = (result.data.rwas ?? []).filter((r) => r.asset_type === 'stock' || r.asset_type === 'etf').slice(0, 8);
    } catch (error) {
      rwaError = (error as Error).message;
    }
    store.logScan({ barcode: null, query: q, productName: null, brand: brands[0]?.brand ?? null, ownerId: brands[0]?.owner.id ?? null, rwaId: brands[0]?.owner.rwaId ?? rwas[0]?.id ?? null, outcome: brands.length || rwas.length ? 'matched' : 'unknown-brand', source: 'search' });
    return c.json({ brands, rwas, rwaError, attribution: ATTRIBUTION });
  });

  app.get('/share/:rwaId', async (c) => {
    const rwaId = c.req.param('rwaId');
    const view = await share.view(rwaId);
    const owner = ownerByRwaId(rwaId);
    return c.json({ ...view, owner: owner ? ownerView(owner) : null });
  });

  app.get('/share/:rwaId/chart', async (c) => {
    const days = Math.min(Math.max(Number(c.req.query('days') ?? 30) || 30, 1), 365);
    return c.json(await share.chart(c.req.param('rwaId'), days));
  });

  app.get('/prices', async (c) => {
    const mints = (c.req.query('mints') ?? '').split(',').filter(isAddress).slice(0, 30);
    if (!mints.length) return c.json({ error: 'mints is required' }, 400);
    return c.json({ ...(await share.livePrices(mints)), attribution: ATTRIBUTION });
  });

  app.get('/quote', async (c) => {
    const mint = c.req.query('mint') ?? '';
    const rwaId = c.req.query('rwaId') ?? '';
    const usd = Number(c.req.query('usd'));
    if (!isAddress(mint) || !rwaId) return c.json({ error: 'mint and rwaId are required' }, 400);
    if (!(usd >= MIN_BUY_USD && usd <= MAX_BUY_USD)) return c.json({ error: `Amount must be $${MIN_BUY_USD} to $${MAX_BUY_USD}` }, 400);
    const [result, info, ref, fx] = await Promise.all([
      share.quote(mint, usd),
      rpc.mintInfo(mint),
      share.reference(rwaId).catch(() => ({ reference: null, warning: null })),
      share.fx().catch(() => null),
    ]);
    if (!result.ok) return c.json({ error: result.message, reason: result.reason }, 422);
    const usdIn = usd * (fx?.fx.usdcUsd ?? 1);
    const tokensOut = uiAmount(result.quote.outAmount, info);
    const minTokensOut = uiAmount(result.quote.otherAmountThreshold, info);
    const p = ref.reference ? premium({ usdIn, tokensOut }, ref.reference.price) : null;
    return c.json({
      mint,
      usd,
      tokensOut,
      minTokensOut,
      executablePrice: usdIn / tokensOut,
      reference: ref.reference,
      referenceWarning: ref.warning,
      premiumPct: p === null ? null : p * 100,
      premiumLine: p === null ? null : premiumLine(p),
      priceImpactPct: Number(result.quote.priceImpactPct) * 100,
      route: result.quote.routePlan.map((r) => r.swapInfo.label ?? 'pool'),
      ngn: fx ? usd * fx.fx.ngnPerUsd : null,
      attribution: ATTRIBUTION,
    });
  });

  app.post('/swap', async (c) => {
    const body = await c.req.json<{ mint?: string; usd?: number; owner?: string }>();
    const { mint = '', usd = 0, owner = '' } = body;
    if (!isAddress(mint) || !isAddress(owner)) return c.json({ error: 'mint and owner must be Solana addresses' }, 400);
    if (!(usd >= MIN_BUY_USD && usd <= MAX_BUY_USD)) return c.json({ error: `Amount must be $${MIN_BUY_USD} to $${MAX_BUY_USD}` }, 400);
    const quote = await jupiter.quoteUsdcTo(mint, usd);
    if (!quote.ok) return c.json({ error: quote.message, reason: quote.reason }, 422);
    const usdc = await rpc.usdcBalance(owner).catch(() => null);
    if (usdc !== null && usdc + 1e-9 < usd) {
      return c.json({ error: `This wallet holds ${usdc.toFixed(2)} USDC, less than $${usd}.`, reason: 'insufficient-usdc', usdc }, 422);
    }
    const info = await rpc.mintInfo(mint);
    const tx = await jupiter.swapTransaction(quote.quote, owner);
    return c.json({
      swapTransaction: tx.swapTransaction,
      lastValidBlockHeight: tx.lastValidBlockHeight,
      tokensOut: uiAmount(quote.quote.outAmount, info),
      minTokensOut: uiAmount(quote.quote.otherAmountThreshold, info),
    });
  });

  app.get('/receipt/:signature', async (c) => {
    const signature = c.req.param('signature');
    const owner = c.req.query('owner') ?? '';
    const mint = c.req.query('mint') ?? '';
    const rwaId = c.req.query('rwaId') ?? '';
    if (!isSignature(signature) || !isAddress(owner) || !isAddress(mint)) return c.json({ error: 'signature, owner and mint are required' }, 400);
    const receipt = await rpc.swapReceipt(signature, owner, mint);
    let reference = null;
    let premiumPct: number | null = null;
    if (receipt.status === 'confirmed' && rwaId && receipt.usdcPaid && receipt.tokensReceived) {
      reference = (await share.reference(rwaId).catch(() => ({ reference: null }))).reference;
      if (reference) premiumPct = premium({ usdIn: receipt.usdcPaid, tokensOut: receipt.tokensReceived }, reference.price) * 100;
    }
    return c.json({
      ...receipt,
      paidPerToken: receipt.usdcPaid && receipt.tokensReceived ? receipt.usdcPaid / receipt.tokensReceived : null,
      reference,
      premiumPct,
      solscanUrl: `https://solscan.io/tx/${signature}`,
      attribution: ATTRIBUTION,
    });
  });

  app.get('/aisle/:owner', async (c) => {
    const owner = c.req.param('owner');
    if (!isAddress(owner)) return c.json({ error: 'owner must be a Solana address' }, 400);
    const mints = (c.req.query('mints') ?? '').split(',').filter(isAddress).slice(0, 30);
    return c.json(await aisleHoldings(cg, rpc, share, owner, mints));
  });

  return app;
}
