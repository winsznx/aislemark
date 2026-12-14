import brandsFile from '../../data/brands.json';

export type Listing = 'us' | 'non-us' | 'private';

export interface Owner {
  id: string;
  name: string;
  ticker: string | null;
  rwaId: string | null;
  listed: Listing;
  brandListUrl: string | null;
  brandListFetched: boolean;
}

export interface BrandRow {
  brand: string;
  aliases: string[];
  ownerId: string;
  category: string;
  verified: boolean;
  note: string;
}

interface BrandsFile {
  checkedOn: string;
  owners: Owner[];
  brands: BrandRow[];
}

export interface BrandMatch {
  owner: Owner;
  /** The brand row that matched, or null when the owner's own name matched. */
  brand: BrandRow | null;
  matchedOn: 'brands' | 'brand-owner' | 'product-name' | 'query';
  matchedText: string;
}

const FILE = brandsFile as BrandsFile;
const OWNERS = new Map(FILE.owners.map((o) => [o.id, o]));

export function normalize(text: string): string {
  return ` ${text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
}

const CORPORATE_WORDS = /\b(the|company|companies|inc|incorporated|corp|corporation|co|plc|ltd|limited|llc|sa|nv|ag|group|holdings|services|international|brands)\b/g;

function ownerKeys(owner: Owner): string[] {
  const full = normalize(owner.name);
  const bare = normalize(full.replace(CORPORATE_WORDS, ' '));
  return [...new Set([full, bare])].filter((k) => k.trim().length >= 3);
}

interface Needle {
  key: string;
  owner: Owner;
  brand: BrandRow | null;
}

/** Longest needles first, so "coca cola zero" beats "coca cola" and a brand beats its owner's name. */
const NEEDLES: Needle[] = (() => {
  const list: Needle[] = [];
  for (const row of FILE.brands) {
    const owner = OWNERS.get(row.ownerId);
    if (!owner) continue;
    for (const name of [row.brand, ...row.aliases]) {
      const key = normalize(name);
      if (key.trim().length >= 2) list.push({ key, owner, brand: row });
    }
  }
  for (const owner of FILE.owners) {
    for (const key of ownerKeys(owner)) list.push({ key, owner, brand: null });
  }
  return list.sort((a, b) => b.key.length - a.key.length || (a.brand ? -1 : 1));
})();

function findIn(text: string): Needle | null {
  const hay = normalize(text);
  return NEEDLES.find((n) => hay.includes(n.key)) ?? null;
}

export interface MatchInput {
  brands: string[];
  brandOwner: string | null;
  productName: string | null;
}

/** Matches Open Facts fields to a curated owner, trusting brand fields over the product name. */
export function matchProduct(input: MatchInput): BrandMatch | null {
  for (const brand of input.brands) {
    const hit = findIn(brand);
    if (hit) return { owner: hit.owner, brand: hit.brand, matchedOn: 'brands', matchedText: brand };
  }
  if (input.brandOwner) {
    const hit = findIn(input.brandOwner);
    if (hit) return { owner: hit.owner, brand: hit.brand, matchedOn: 'brand-owner', matchedText: input.brandOwner };
  }
  // A product name mentions words like "apple" or "orange" too often to trust when the pack names another brand.
  if (input.productName && input.brands.length === 0) {
    const hit = findIn(input.productName);
    if (hit) return { owner: hit.owner, brand: hit.brand, matchedOn: 'product-name', matchedText: input.productName };
  }
  return null;
}

/** Brand and owner suggestions for typed search, best first. */
export function searchBrands(query: string, limit = 8): BrandMatch[] {
  const q = normalize(query).trim();
  if (q.length < 2) return [];
  const seen = new Set<string>();
  const results: Array<BrandMatch & { score: number }> = [];
  for (const needle of NEEDLES) {
    const key = needle.key.trim();
    let score = -1;
    if (key === q) score = 3;
    else if (key.startsWith(q)) score = 2;
    else if (key.includes(` ${q}`) || key.includes(q)) score = 1;
    if (score < 0) continue;
    const id = `${needle.owner.id}:${needle.brand?.brand ?? ''}`;
    if (seen.has(id)) continue;
    seen.add(id);
    results.push({ owner: needle.owner, brand: needle.brand, matchedOn: 'query', matchedText: query, score });
  }
  return results
    .sort((a, b) => b.score - a.score || Number(b.owner.listed === 'us') - Number(a.owner.listed === 'us'))
    .slice(0, limit)
    .map(({ score: _score, ...match }) => match);
}

export function ownerById(id: string): Owner | undefined {
  return OWNERS.get(id);
}

export function ownerByRwaId(rwaId: string): Owner | undefined {
  return FILE.owners.find((o) => o.rwaId === rwaId);
}

export function brandsOf(ownerId: string): BrandRow[] {
  return FILE.brands.filter((b) => b.ownerId === ownerId);
}

export const BRAND_TABLE_STATS = {
  checkedOn: FILE.checkedOn,
  owners: FILE.owners.length,
  brands: FILE.brands.length,
  verified: FILE.brands.filter((b) => b.verified).length,
};
