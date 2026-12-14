import type { Env } from './env';
import { USDC_MINT } from './jupiter';

const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

export function isAddress(value: string): boolean {
  return BASE58.test(value);
}

export function isSignature(value: string): boolean {
  return SIGNATURE.test(value);
}

interface TokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string; decimals: number; uiAmount: number | null };
}

interface TransactionResult {
  slot: number;
  blockTime: number | null;
  meta: {
    err: unknown;
    fee: number;
    preTokenBalances?: TokenBalance[];
    postTokenBalances?: TokenBalance[];
  } | null;
}

export interface SwapReceipt {
  signature: string;
  status: 'confirmed' | 'failed' | 'not-found';
  slot: number | null;
  blockTime: string | null;
  feeSol: number | null;
  usdcPaid: number | null;
  tokensReceived: number | null;
  error: string | null;
}

function ownerDelta(meta: NonNullable<TransactionResult['meta']>, owner: string, mint: string, multiplier: number): number {
  const sum = (list: TokenBalance[] | undefined) =>
    (list ?? [])
      .filter((b) => b.owner === owner && b.mint === mint)
      .reduce((s, b) => s + uiAmount(b.uiTokenAmount.amount, { decimals: b.uiTokenAmount.decimals, multiplier }), 0);
  return sum(meta.postTokenBalances) - sum(meta.preTokenBalances);
}

export interface MintInfo {
  mint: string;
  decimals: number;
  /** Token-2022 scaled UI multiplier in force now; 1 for plain mints. */
  multiplier: number;
  program: string;
}

/** Converts a raw on-chain amount to the units holders and price feeds use. */
export function uiAmount(raw: string | number, info: Pick<MintInfo, 'decimals' | 'multiplier'>): number {
  return (Number(raw) / 10 ** info.decimals) * info.multiplier;
}

interface ScaledUiConfig {
  multiplier: string;
  newMultiplier: string;
  newMultiplierEffectiveTimestamp: number;
}

export function effectiveMultiplier(config: ScaledUiConfig | undefined, nowS: number): number {
  if (!config) return 1;
  const value = nowS >= config.newMultiplierEffectiveTimestamp ? config.newMultiplier : config.multiplier;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

const MINT_TTL_MS = 10 * 60_000;

export class SolanaRpc {
  private readonly mints = new Map<string, { at: number; info: Promise<MintInfo> }>();

  constructor(private readonly env: Env) {}

  mintInfo(mint: string): Promise<MintInfo> {
    const hit = this.mints.get(mint);
    if (hit && Date.now() - hit.at < MINT_TTL_MS) return hit.info;
    const info = this.call<{
      value: { owner: string; data: { parsed: { info: { decimals: number; extensions?: Array<{ extension: string; state: unknown }> } } } } | null;
    }>('getAccountInfo', [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }]).then((result) => {
      if (!result.value) throw new Error(`Mint ${mint} not found`);
      const parsed = result.value.data.parsed.info;
      const scaled = parsed.extensions?.find((e) => e.extension === 'scaledUiAmountConfig')?.state as ScaledUiConfig | undefined;
      return { mint, decimals: parsed.decimals, multiplier: effectiveMultiplier(scaled, Date.now() / 1000), program: result.value.owner };
    });
    info.catch(() => this.mints.delete(mint));
    this.mints.set(mint, { at: Date.now(), info });
    return info;
  }

  private async call<T>(method: string, params: unknown[]): Promise<T> {
    const response = await fetch(this.env.solanaRpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Solana RPC ${response.status} on ${method}`);
    const body = (await response.json()) as { result?: T; error?: { message: string } };
    if (body.error) throw new Error(`Solana RPC ${method}: ${body.error.message}`);
    return body.result as T;
  }

  /** Reads a confirmed swap back from the chain: what the owner paid in USDC and received of the mint. */
  async swapReceipt(signature: string, owner: string, mint: string): Promise<SwapReceipt> {
    const tx = await this.call<TransactionResult | null>('getTransaction', [
      signature,
      { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 },
    ]);
    const info = await this.mintInfo(mint);
    if (!tx || !tx.meta) {
      return { signature, status: 'not-found', slot: null, blockTime: null, feeSol: null, usdcPaid: null, tokensReceived: null, error: null };
    }
    return {
      signature,
      status: tx.meta.err ? 'failed' : 'confirmed',
      slot: tx.slot,
      blockTime: tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : null,
      feeSol: tx.meta.fee / 1e9,
      usdcPaid: -ownerDelta(tx.meta, owner, USDC_MINT, 1),
      tokensReceived: ownerDelta(tx.meta, owner, mint, info.multiplier),
      error: tx.meta.err ? JSON.stringify(tx.meta.err) : null,
    };
  }

  /** The owner's balance of each mint across both token programs. Mints the owner doesn't hold come back as 0. */
  async balances(owner: string, mints: string[]): Promise<Record<string, number>> {
    const wanted = new Set(mints);
    const infos = new Map(await Promise.all(mints.map(async (m) => [m, await this.mintInfo(m)] as const)));
    const totals: Record<string, number> = Object.fromEntries(mints.map((m) => [m, 0]));
    for (const programId of TOKEN_PROGRAMS) {
      const result = await this.call<{
        value: Array<{ account: { data: { parsed: { info: { mint: string; tokenAmount: { uiAmount: number | null; amount: string; decimals: number } } } } } }>;
      }>('getTokenAccountsByOwner', [owner, { programId }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
      for (const entry of result.value) {
        const info = entry.account.data.parsed.info;
        if (!wanted.has(info.mint)) continue;
        const multiplier = infos.get(info.mint)?.multiplier ?? 1;
        totals[info.mint] = (totals[info.mint] ?? 0) + uiAmount(info.tokenAmount.amount, { decimals: info.tokenAmount.decimals, multiplier });
      }
    }
    return totals;
  }

  async usdcBalance(owner: string): Promise<number> {
    const totals = await this.balances(owner, [USDC_MINT]);
    return totals[USDC_MINT] ?? 0;
  }
}
