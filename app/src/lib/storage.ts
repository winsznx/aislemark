import AsyncStorage from '@react-native-async-storage/async-storage';

/** A product the person scanned or searched, kept on the phone only. */
export interface AisleItem {
  id: string;
  productName: string;
  imageUrl: string | null;
  barcode: string | null;
  ownerName: string;
  ticker: string;
  rwaId: string;
  scannedAt: string;
  /** Reference price of the share when scanned, for "since you scanned". */
  priceAtScan: number | null;
  purchases: Purchase[];
}

export interface Purchase {
  signature: string;
  symbol: string;
  mint: string;
  usdcPaid: number;
  tokensReceived: number;
  paidPerToken: number;
  premiumPct: number | null;
  at: string;
}

const AISLE_KEY = 'aislemark.aisle.v1';
const WALLET_KEY = 'aislemark.wallet.v1';
const DEVNET_PROOF_KEY = 'aislemark.devnet-proof.v1';

export async function readAisle(): Promise<AisleItem[]> {
  const raw = await AsyncStorage.getItem(AISLE_KEY);
  return raw ? (JSON.parse(raw) as AisleItem[]) : [];
}

async function writeAisle(items: AisleItem[]): Promise<void> {
  await AsyncStorage.setItem(AISLE_KEY, JSON.stringify(items));
}

/** Adds or refreshes a scanned product; keeps its purchases. */
export async function rememberScan(item: Omit<AisleItem, 'purchases' | 'scannedAt'>): Promise<void> {
  const items = await readAisle();
  const existing = items.find((i) => i.id === item.id);
  if (existing) {
    Object.assign(existing, { ...item, priceAtScan: existing.priceAtScan ?? item.priceAtScan });
  } else {
    items.unshift({ ...item, scannedAt: new Date().toISOString(), purchases: [] });
  }
  await writeAisle(items);
}

export async function recordPurchase(itemId: string, purchase: Purchase): Promise<void> {
  const items = await readAisle();
  const item = items.find((i) => i.id === itemId);
  if (!item) throw new Error('Product is no longer in My aisle');
  if (!item.purchases.some((p) => p.signature === purchase.signature)) item.purchases.unshift(purchase);
  await writeAisle(items);
}

export async function forgetItem(itemId: string): Promise<void> {
  await writeAisle((await readAisle()).filter((i) => i.id !== itemId));
}

export async function readWallet(): Promise<string | null> {
  return AsyncStorage.getItem(WALLET_KEY);
}

export async function saveWallet(address: string | null): Promise<void> {
  if (address) await AsyncStorage.setItem(WALLET_KEY, address);
  else await AsyncStorage.removeItem(WALLET_KEY);
}

export interface DevnetProof {
  account: string;
  signature: string;
  at: string;
}

export async function readDevnetProof(): Promise<DevnetProof | null> {
  const raw = await AsyncStorage.getItem(DEVNET_PROOF_KEY);
  return raw ? (JSON.parse(raw) as DevnetProof) : null;
}

export async function saveDevnetProof(proof: DevnetProof): Promise<void> {
  await AsyncStorage.setItem(DEVNET_PROOF_KEY, JSON.stringify(proof));
}
