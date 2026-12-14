import type { Env } from './env';

export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const USDC_DECIMALS = 6;
const MAX_ACCOUNTS = 40;
const SLIPPAGE_BPS = 100;

export interface JupiterQuote {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold: string;
  priceImpactPct: string;
  routePlan: Array<{ swapInfo: { label?: string; ammKey: string } }>;
  [key: string]: unknown;
}

export type QuoteOutcome =
  | { ok: true; quote: JupiterQuote }
  | { ok: false; reason: 'not-tradable' | 'no-route' | 'error'; message: string };

export class Jupiter {
  private readonly base: string;
  private readonly headers: Record<string, string>;

  constructor(env: Env) {
    this.base = env.jupiterKey ? 'https://api.jup.ag/swap/v1' : 'https://lite-api.jup.ag/swap/v1';
    this.headers = { accept: 'application/json', 'content-type': 'application/json' };
    if (env.jupiterKey) this.headers['x-api-key'] = env.jupiterKey;
  }

  async quoteUsdcTo(mint: string, usd: number): Promise<QuoteOutcome> {
    const amount = Math.round(usd * 10 ** USDC_DECIMALS);
    const url = `${this.base}/quote?inputMint=${USDC_MINT}&outputMint=${mint}&amount=${amount}&slippageBps=${SLIPPAGE_BPS}&maxAccounts=${MAX_ACCOUNTS}&restrictIntermediateTokens=true`;
    try {
      const response = await fetch(url, { headers: this.headers, signal: AbortSignal.timeout(10_000) });
      const body = (await response.json()) as JupiterQuote & { error?: string; errorCode?: string };
      if (response.ok && body.outAmount) return { ok: true, quote: body };
      if (body.errorCode === 'TOKEN_NOT_TRADABLE') return { ok: false, reason: 'not-tradable', message: body.error ?? 'not tradable' };
      if (body.errorCode === 'COULD_NOT_FIND_ANY_ROUTE' || body.errorCode === 'NO_ROUTES_FOUND') {
        return { ok: false, reason: 'no-route', message: body.error ?? 'no route' };
      }
      return { ok: false, reason: 'error', message: body.error ?? `Jupiter ${response.status}` };
    } catch (error) {
      return { ok: false, reason: 'error', message: error instanceof Error ? error.message : String(error) };
    }
  }

  /** Builds the unsigned versioned swap transaction for the user's wallet to sign. */
  async swapTransaction(quote: JupiterQuote, userPublicKey: string): Promise<{ swapTransaction: string; lastValidBlockHeight: number }> {
    const response = await fetch(`${this.base}/swap`, {
      method: 'POST',
      headers: this.headers,
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        quoteResponse: quote,
        userPublicKey,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 200_000, priorityLevel: 'medium' } },
      }),
    });
    const body = (await response.json()) as { swapTransaction?: string; lastValidBlockHeight?: number; error?: string };
    if (!response.ok || !body.swapTransaction) throw new Error(body.error ?? `Jupiter swap ${response.status}`);
    return { swapTransaction: body.swapTransaction, lastValidBlockHeight: body.lastValidBlockHeight ?? 0 };
  }
}
