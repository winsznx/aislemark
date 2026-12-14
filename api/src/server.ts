import { createApp } from './app';
import { Coingecko } from './coingecko';
import { Store } from './db';
import { loadEnv } from './env';
import { Jupiter } from './jupiter';
import { ShareService } from './share';
import { SolanaRpc } from './solana';

const env = loadEnv();
const store = new Store(env.dbPath);
const cg = new Coingecko(env, store);
const jupiter = new Jupiter(env);
const rpc = new SolanaRpc(env);
const share = new ShareService(cg, jupiter, rpc);
const app = createApp({ store, cg, jupiter, rpc, share });

const server = Bun.serve({ port: env.port, hostname: '0.0.0.0', fetch: app.fetch, idleTimeout: 60 });
console.log(`aislemark-api on :${server.port}, CoinGecko plan ${env.coingeckoPlan}`);

function shutdown(): void {
  server.stop();
  store.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
