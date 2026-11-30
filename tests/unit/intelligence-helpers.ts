import type { CatalogRepo, StartupRecord } from "../../src/lib/intelligence/types.ts";
import { cleanText, tokenize } from "../../src/lib/intelligence/normalize.ts";

export const U1 = "11111111-1111-4111-8111-111111111111";
export const U2 = "22222222-2222-4222-8222-222222222222";
export const U3 = "33333333-3333-4333-8333-333333333333";
export const U4 = "44444444-4444-4444-8444-444444444444";

export function rec(over: Partial<StartupRecord> & { id: string; name: string }): StartupRecord {
  return { description: "", industry: null, businessModel: null, ...over };
}

export class MemCatalog implements CatalogRepo {
  rows: StartupRecord[];
  constructor(rows: StartupRecord[] = []) {
    this.rows = rows;
  }
  async findCandidates(opts: { terms: string[]; limit: number; prefix?: boolean }): Promise<StartupRecord[]> {
    if (opts.terms.length === 0) return this.rows.slice(0, opts.limit);
    return this.rows
      .filter((r) => {
        const t = new Set(tokenize(`${r.name} ${r.description} ${(r.aliases ?? []).join(" ")}`));
        return opts.terms.some((x) => (opts.prefix ? [...t, ...cleanText(`${r.name} ${(r.aliases ?? []).join(" ")}`).split(" ")].some((w) => w.startsWith(x)) : t.has(x)));
      })
      .slice(0, opts.limit);
  }
  async getByIds(ids: string[]): Promise<StartupRecord[]> {
    return this.rows.filter((r) => ids.includes(r.id));
  }
}
