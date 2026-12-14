export type CoingeckoPlan = 'keyless' | 'demo' | 'pro';

export interface Env {
  port: number;
  dbPath: string;
  coingeckoKey: string | null;
  coingeckoPlan: CoingeckoPlan;
  jupiterKey: string | null;
  solanaRpcUrl: string;
  publicBaseUrl: string;
}

function readPlan(key: string | null): CoingeckoPlan {
  const declared = process.env.COINGECKO_PLAN?.trim().toLowerCase();
  if (!key) return 'keyless';
  if (declared === 'pro' || declared === 'analyst') return 'pro';
  return 'demo';
}

export function loadEnv(): Env {
  const coingeckoKey = process.env.COINGECKO_API_KEY?.trim() || null;
  return {
    port: Number(process.env.PORT ?? 8801),
    dbPath: process.env.DB_PATH ?? './aislemark.db',
    coingeckoKey,
    coingeckoPlan: readPlan(coingeckoKey),
    jupiterKey: process.env.JUPITER_API_KEY?.trim() || null,
    solanaRpcUrl: process.env.SOLANA_RPC_URL?.trim() || 'https://api.mainnet-beta.solana.com',
    publicBaseUrl: process.env.PUBLIC_BASE_URL?.trim() || 'https://aislemark.vercel.app',
  };
}
