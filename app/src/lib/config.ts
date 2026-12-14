import Constants from 'expo-constants';

interface Extra {
  apiBaseUrl: string;
  identityUri: string;
}

const extra = Constants.expoConfig?.extra as Partial<Extra> | undefined;

export const API_BASE_URL = extra?.apiBaseUrl ?? 'https://aislemark.vercel.app/api';
export const IDENTITY_URI = extra?.identityUri ?? 'https://aislemark.vercel.app';
export const DEVNET_RPC = 'https://api.devnet.solana.com';
export const MAINNET_CHAIN = 'solana:mainnet';
export const DEVNET_CHAIN = 'solana:devnet';
export const ATTRIBUTION = 'Data by CoinGecko API';
