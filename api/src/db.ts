import { Database } from 'bun:sqlite';

export interface CachedRow {
  body: string;
  fetchedAt: number;
}

export interface ScanLogEntry {
  barcode: string | null;
  query: string | null;
  productName: string | null;
  brand: string | null;
  ownerId: string | null;
  rwaId: string | null;
  outcome: 'matched' | 'unlisted-owner' | 'unknown-brand' | 'not-found' | 'error';
  source: string | null;
}

export class Store {
  private readonly db: Database;

  constructor(path: string) {
    this.db = new Database(path, { create: true });
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS cache (
        key TEXT PRIMARY KEY,
        body TEXT NOT NULL,
        fetched_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS scan_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at INTEGER NOT NULL,
        barcode TEXT,
        query TEXT,
        product_name TEXT,
        brand TEXT,
        owner_id TEXT,
        rwa_id TEXT,
        outcome TEXT NOT NULL,
        source TEXT
      );
    `);
  }

  readCache(key: string): CachedRow | null {
    const row = this.db
      .query<{ body: string; fetched_at: number }, [string]>('SELECT body, fetched_at FROM cache WHERE key = ?')
      .get(key);
    return row ? { body: row.body, fetchedAt: row.fetched_at } : null;
  }

  writeCache(key: string, body: string, fetchedAt: number): void {
    this.db
      .query('INSERT INTO cache (key, body, fetched_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at')
      .run(key, body, fetchedAt);
  }

  logScan(entry: ScanLogEntry): void {
    this.db
      .query('INSERT INTO scan_log (at, barcode, query, product_name, brand, owner_id, rwa_id, outcome, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(Date.now(), entry.barcode, entry.query, entry.productName, entry.brand, entry.ownerId, entry.rwaId, entry.outcome, entry.source);
  }

  scanStats(): { total: number; byOutcome: Record<string, number> } {
    const rows = this.db.query<{ outcome: string; n: number }, []>('SELECT outcome, COUNT(*) AS n FROM scan_log GROUP BY outcome').all();
    const byOutcome: Record<string, number> = {};
    let total = 0;
    for (const row of rows) {
      byOutcome[row.outcome] = row.n;
      total += row.n;
    }
    return { total, byOutcome };
  }

  close(): void {
    this.db.close();
  }
}
