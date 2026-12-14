import type { Store } from './db';
import type { CoingeckoPlan, Env } from './env';

/** Endpoints CoinGecko keeps off the keyless and Demo tiers (Basic or Analyst and above). */
const PAID_ONLY = [
  /^\/onchain\/wallets\//,
  /^\/coins\/megafilter/,
  /^\/derivatives\/underlyings(\?|$)/,
  /^\/rwas\/[^/]+\/tickers/,
  /^\/rwas\/[^/]+\/market_chart/,
];

const RATE_PER_MINUTE: Record<CoingeckoPlan, number> = { keyless: 5, demo: 28, pro: 450 };
/** CoinGecko's own keyless onchain API, used for /onchain paths when no CoinGecko key is set. */
const GECKOTERMINAL_BASE = 'https://api.geckoterminal.com/api/v2';
const GECKOTERMINAL_RATE_PER_MINUTE = 25;
const COOLDOWN_AFTER_429_MS = 60_000;

export class UpstreamError extends Error {
  constructor(
    readonly status: number,
    readonly endpoint: string,
    message: string,
  ) {
    super(message);
  }
}

export class PlanError extends Error {
  constructor(readonly endpoint: string) {
    super(`${endpoint} needs a paid CoinGecko plan`);
  }
}

export interface CgResult<T> {
  data: T;
  fetchedAt: number;
  stale: boolean;
}

/** Endpoint family used for 429 cooldowns: the path with ids stripped. */
function family(path: string): string {
  return path.split('?')[0]!.split('/').slice(0, 3).join('/');
}

export class Coingecko {
  private readonly baseUrl: string;
  private readonly headers: Record<string, string>;
  private readonly inflight = new Map<string, Promise<CgResult<unknown>>>();
  private readonly cooldownUntil = new Map<string, number>();
  private readonly recentCalls: number[] = [];
  private readonly recentTerminalCalls: number[] = [];

  constructor(
    private readonly env: Env,
    private readonly store: Store,
  ) {
    this.baseUrl = env.coingeckoPlan === 'pro' ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
    this.headers = { accept: 'application/json' };
    if (env.coingeckoKey) {
      this.headers[env.coingeckoPlan === 'pro' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = env.coingeckoKey;
    }
  }

  get plan(): CoingeckoPlan {
    return this.env.coingeckoPlan;
  }

  /** Where a path is served from on this plan: keyless onchain calls go to GeckoTerminal. */
  sourceFor(path: string): 'coingecko' | 'geckoterminal' {
    return this.plan === 'keyless' && path.startsWith('/onchain/') ? 'geckoterminal' : 'coingecko';
  }

  supports(path: string): boolean {
    return this.env.coingeckoPlan === 'pro' || !PAID_ONLY.some((re) => re.test(path));
  }

  /**
   * GET a CoinGecko path through the SQLite cache. Fresh rows within ttlMs are served without a call.
   * On an upstream failure a stale row is served and flagged, so a 429 never blanks a screen that had data.
   */
  async get<T>(path: string, ttlMs: number): Promise<CgResult<T>> {
    if (!this.supports(path)) throw new PlanError(path);
    const key = `cg:${path}`;
    const cached = this.store.readCache(key);
    if (cached && Date.now() - cached.fetchedAt < ttlMs) {
      return { data: JSON.parse(cached.body) as T, fetchedAt: cached.fetchedAt, stale: false };
    }
    const pending = this.inflight.get(key);
    if (pending) return pending as Promise<CgResult<T>>;

    const request = this.fetchAndStore<T>(path, key).catch((error: unknown) => {
      if (cached) return { data: JSON.parse(cached.body) as T, fetchedAt: cached.fetchedAt, stale: true };
      throw error;
    });
    this.inflight.set(key, request);
    try {
      return await request;
    } finally {
      this.inflight.delete(key);
    }
  }

  private async fetchAndStore<T>(path: string, key: string): Promise<CgResult<T>> {
    const fam = family(path);
    const blockedUntil = this.cooldownUntil.get(fam) ?? 0;
    if (Date.now() < blockedUntil) throw new UpstreamError(429, fam, `${fam} cooling down after a 429`);
    const viaTerminal = this.sourceFor(path) === 'geckoterminal';
    await this.waitForBudget(viaTerminal ? this.recentTerminalCalls : this.recentCalls, viaTerminal ? GECKOTERMINAL_RATE_PER_MINUTE : RATE_PER_MINUTE[this.plan]);

    const url = viaTerminal ? `${GECKOTERMINAL_BASE}${path.replace(/^\/onchain/, '')}` : `${this.baseUrl}${path}`;
    const response = await fetch(url, { headers: viaTerminal ? { accept: 'application/json' } : this.headers, signal: AbortSignal.timeout(15_000) });
    if (response.status === 429) {
      this.cooldownUntil.set(fam, Date.now() + COOLDOWN_AFTER_429_MS);
      throw new UpstreamError(429, fam, `CoinGecko rate limit on ${fam}`);
    }
    if (response.status === 401 || response.status === 403) {
      throw new UpstreamError(response.status, fam, `CoinGecko refused ${fam} on the ${this.plan} plan`);
    }
    if (!response.ok) throw new UpstreamError(response.status, fam, `CoinGecko ${response.status} on ${fam}`);
    const body = await response.text();
    const fetchedAt = Date.now();
    this.store.writeCache(key, body, fetchedAt);
    return { data: JSON.parse(body) as T, fetchedAt, stale: false };
  }

  /** Spreads calls so a burst of screens can't trip the plan's per-minute limit. */
  private async waitForBudget(calls: number[], limit: number): Promise<void> {
    for (;;) {
      const now = Date.now();
      while (calls.length && now - calls[0]! > 60_000) calls.shift();
      if (calls.length < limit) {
        calls.push(now);
        return;
      }
      const waitMs = 60_000 - (now - calls[0]!) + 50;
      if (waitMs > 20_000) throw new UpstreamError(429, 'budget', 'CoinGecko call budget for this minute is spent');
      await Bun.sleep(waitMs);
    }
  }
}
