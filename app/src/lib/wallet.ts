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
  type Signature,
  signature as toSignature,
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
        return "The wallet didn't send it. Either the request was declined, or the network refused it, for example when the wallet has no SOL for the fee.";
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
const LAMPORTS_PER_SOL = 1_000_000_000;
/** One memo signature costs 5,000 lamports; ask for a little headroom. */
export const DEVNET_MIN_LAMPORTS = 10_000n;
const CONFIRM_TIMEOUT_MS = 45_000;
const CONFIRM_POLL_MS = 1_500;

/** An unsigned devnet transaction with one memo instruction, fee paid by the connected account. */
async function memoTransaction(feePayer: Address, memo: string): Promise<Uint8Array> {
  const { value: blockhash } = await devnetRpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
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

async function waitForDevnetConfirmation(signature: Signature): Promise<void> {
  const deadline = Date.now() + CONFIRM_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const { value } = await devnetRpc.getSignatureStatuses([signature]).send();
    const status = value[0];
    if (status?.err) throw new Error(`Devnet rejected the transaction: ${JSON.stringify(status.err)}`);
    if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') return;
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_POLL_MS));
  }
  throw new Error(`Sent, but devnet hasn't confirmed it after ${CONFIRM_TIMEOUT_MS / 1000} seconds. Look it up on Solscan: ${signature}`);
}

export interface DevnetCheck {
  account: string;
  signature: string;
}

/** Connects the wallet on devnet and returns its address and devnet balance in lamports. */
export async function connectDevnet(): Promise<{ account: string; lamports: bigint }> {
  const account = await connect('devnet');
  return { account, lamports: await devnetLamports(account) };
}

export async function devnetLamports(account: string): Promise<bigint> {
  const { value } = await devnetRpc.getBalance(address(account), { commitment: 'confirmed' }).send();
  return value;
}

/** Signs and sends one memo transaction on devnet and waits for confirmation: the wallet-signing proof. */
export async function sendDevnetMemo(account: string): Promise<DevnetCheck> {
  const tx = await memoTransaction(address(account), `Aislemark wallet check ${new Date().toISOString()}`);
  const [signatureBytes] = await SeekerConnect.signAndSendTransactions([tx], { commitment: 'confirmed' });
  if (!signatureBytes) throw new Error('The wallet returned no signature');
  const signature = toSignature(getBase58Decoder().decode(signatureBytes));
  await waitForDevnetConfirmation(signature);
  await leaveDevnet();
  return { account, signature };
}

/** Purchases happen on mainnet: drop the devnet authorization once the check is over. */
export async function leaveDevnet(): Promise<void> {
  if (configuredFor !== 'devnet') return;
  await SeekerConnect.disconnect();
  configuredFor = null;
}

export function formatSol(lamports: bigint): string {
  return `${(Number(lamports) / LAMPORTS_PER_SOL).toLocaleString('en-US', { maximumFractionDigits: 6 })} SOL`;
}
