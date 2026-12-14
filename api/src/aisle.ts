import type { Coingecko } from './coingecko';
import { USDC_MINT } from './jupiter';
import type { ShareService } from './share';
import type { SolanaRpc } from './solana';

export interface Holding {
  mint: string;
  amount: number;
  priceUsd: number | null;
  valueUsd: number | null;
}

export interface AisleHoldings {
  owner: string;
  holdings: Holding[];
  usdc: number;
  source: 'coingecko-wallet-balances' | 'solana-rpc+coingecko-onchain-prices';
  stale: boolean;
  attribution: string;
}

interface WalletBalancesResponse {
  data?: Array<{
    attributes?: {
      token_address?: string;
      address?: string;
      balance?: string | number;
      price_usd?: string | number | null;
      value_usd?: string | number | null;
    };
  }>;
}

function num(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** The connected wallet's balance and value of each mint it bought through Aislemark. */
export async function aisleHoldings(cg: Coingecko, rpc: SolanaRpc, share: ShareService, owner: string, mints: string[]): Promise<AisleHoldings> {
  const walletPath = `/onchain/wallets/${owner}/balances?networks=solana`;
  // Off by default: the Analyst-only wallet endpoint is untested here, and tokenized stocks need the
  // mint's scaled UI multiplier, which RPC amounts below apply exactly.
  if (process.env.AISLE_USE_WALLET_BALANCES === '1' && cg.supports(walletPath)) {
    try {
      const result = await cg.get<WalletBalancesResponse>(walletPath, 30_000);
      const rows = result.data.data ?? [];
      const find = (mint: string) => rows.find((r) => (r.attributes?.token_address ?? r.attributes?.address) === mint)?.attributes;
      return {
        owner,
        holdings: mints.map((mint) => {
          const row = find(mint);
          return { mint, amount: num(row?.balance) ?? 0, priceUsd: num(row?.price_usd), valueUsd: num(row?.value_usd) };
        }),
        usdc: num(find(USDC_MINT)?.balance) ?? 0,
        source: 'coingecko-wallet-balances',
        stale: result.stale,
        attribution: 'Data by CoinGecko API',
      };
    } catch (error) {
      console.warn(`wallet balances fell back to RPC: ${(error as Error).message}`);
    }
  }

  const balances = await rpc.balances(owner, [...mints, USDC_MINT]);
  const live = mints.length ? await share.livePrices(mints) : { prices: {} as Record<string, number | null>, stale: false };
  return {
    owner,
    holdings: mints.map((mint) => {
      const amount = balances[mint] ?? 0;
      const priceUsd = live.prices[mint] ?? null;
      return { mint, amount, priceUsd, valueUsd: priceUsd === null ? null : amount * priceUsd };
    }),
    usdc: balances[USDC_MINT] ?? 0,
    source: 'solana-rpc+coingecko-onchain-prices',
    stale: live.stale,
    attribution: 'Data by CoinGecko API',
  };
}
