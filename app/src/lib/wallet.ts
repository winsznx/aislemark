import {
  AccountRole,
  type Address,
  address,
  appendTransactionMessageInstruction,
  compileTransaction,
  createSolanaRpc,
  createTransactionMessage,
  getBase58Decoder,
  getTransactionEncoder,
  getUtf8Encoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from '@solana/kit';
import { SeekerConnect, SeekerConnectError, type StoredAuthorization } from '@solana-mobile/seeker-connect-react-native';
import { DEVNET_CHAIN, DEVNET_RPC, IDENTITY_URI, MAINNET_CHAIN } from './config';

const MEMO_PROGRAM = address('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const IDENTITY = { name: 'Aislemark', uri: IDENTITY_URI, icon: 'icon.png' };

export type Cluster = 'mainnet' | 'devnet';

let configuredFor: Cluster | null = null;

/** Seeker Connect holds one chain per configuration; reconfigure when the cluster changes. */
async function configure(cluster: Cluster): Promise<void> {
  if (configuredFor === cluster) return;
  await SeekerConnect.configure({ identity: IDENTITY, chain: cluster === 'mainnet' ? MAINNET_CHAIN : DEVNET_CHAIN });
  configuredFor = cluster;
}

export function describeWalletError(error: unknown): string {
  if (error instanceof SeekerConnectError) {
    switch (error.code) {
      case 'no-wallet-found':
        return 'No Solana wallet on this phone. Install Seed Vault Wallet, Phantom or Solflare, then try again.';
      case 'authorization-declined':
        return 'The wallet declined the connection.';
      case 'request-declined':
        return 'You declined the request in the wallet. Nothing was sent.';
      case 'cancelled':
      case 'session-closed':
        return 'The wallet closed before finishing. Nothing was sent.';
      case 'association-failed':
        return "The wallet didn't answer in time. Open it once, then try again.";
      default:
        return `Wallet error (${error.code}): ${error.message}`;
    }
  }
  return error instanceof Error ? error.message : String(error);
}

export async function restore(cluster: Cluster = 'mainnet'): Promise<StoredAuthorization | null> {
  await configure(cluster);
  return SeekerConnect.restore();
}

export async function connect(cluster: Cluster = 'mainnet'): Promise<string> {
  await configure(cluster);
  const auth = await SeekerConnect.connect();
  const account = auth.accounts[0];
  if (!account) throw new Error('The wallet returned no account');
  return account.address;
}

export async function disconnect(): Promise<void> {
  await SeekerConnect.disconnect();
}

export async function walletAvailability(): Promise<'certified' | 'other' | 'none'> {
  await configure(configuredFor ?? 'mainnet');
  return SeekerConnect.walletAvailability();
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = globalThis.atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Signs and sends a server-built versioned transaction (Jupiter swap) on mainnet; returns the signature. */
export async function signAndSendBase64(transaction: string): Promise<string> {
  await configure('mainnet');
  const [signature] = await SeekerConnect.signAndSendTransactions([base64ToBytes(transaction)], { commitment: 'confirmed' });
  if (!signature) throw new Error('The wallet returned no signature');
  return getBase58Decoder().decode(signature);
}

const devnetRpc = createSolanaRpc(DEVNET_RPC);

/** An unsigned devnet transaction with one memo instruction, fee paid by the connected account. */
async function memoTransaction(feePayer: Address, memo: string): Promise<Uint8Array> {
  const { value: blockhash } = await devnetRpc.getLatestBlockhash().send();
  const message = pipe(
    createTransactionMessage({ version: 'legacy' }),
    (m) => setTransactionMessageFeePayer(feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) =>
      appendTransactionMessageInstruction(
        {
          programAddress: MEMO_PROGRAM,
          accounts: [{ address: feePayer, role: AccountRole.WRITABLE_SIGNER }],
          data: getUtf8Encoder().encode(memo),
        },
        m,
      ),
  );
  return new Uint8Array(getTransactionEncoder().encode(compileTransaction(message)));
}

export interface DevnetCheck {
  account: string;
  signature: string;
  explorerUrl: string;
}

/** Connects on devnet and signs and sends one memo transaction: the wallet-signing proof. */
export async function devnetMemoCheck(): Promise<DevnetCheck> {
  const account = await connect('devnet');
  const tx = await memoTransaction(address(account), `Aislemark wallet check ${new Date().toISOString()}`);
  const [signature] = await SeekerConnect.signAndSendTransactions([tx], { commitment: 'confirmed' });
  if (!signature) throw new Error('The wallet returned no signature');
  const sig = getBase58Decoder().decode(signature);
  // Leave the wallet authorized for mainnet, where purchases happen.
  await SeekerConnect.disconnect();
  configuredFor = null;
  return { account, signature: sig, explorerUrl: `https://solscan.io/tx/${sig}?cluster=devnet` };
}

export async function devnetBalanceSol(account: string): Promise<number> {
  const { value } = await devnetRpc.getBalance(address(account)).send();
  return Number(value) / 1e9;
}
