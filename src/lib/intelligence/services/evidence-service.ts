import { completenessScore, findDuplicateSources, groupClaims, validateSourceInput } from "../evidence.ts";
import type { ClaimGroup, SourceInput, ValidSource } from "../evidence.ts";
import type { VerificationStatus } from "../taxonomy.ts";
import type { CatalogRepo } from "../types.ts";
import { ServiceError } from "./errors.ts";

export interface StoredSource extends ValidSource {
  id: string;
  startupId: string;
  verificationStatus: VerificationStatus;
}

export interface SourceRepo {
  list(startupId: string): Promise<StoredSource[]>;
  add(startupId: string, source: ValidSource): Promise<StoredSource>;
}

export interface EvidenceView {
  sources: StoredSource[];
  duplicateGroups: string[][];
  claimGroups: ClaimGroup[];
  completeness: { score: number; present: string[]; missing: string[] };
  /** Shown instead of a guess when there are no sources. */
  note: string | null;
}

export class EvidenceService {
  private catalog: CatalogRepo;
  private sources: SourceRepo;

  constructor(catalog: CatalogRepo, sources: SourceRepo) {
    this.catalog = catalog;
    this.sources = sources;
  }

  async forStartup(id: string): Promise<EvidenceView | null> {
    const [r] = await this.catalog.getByIds([id]);
    if (!r) return null;
    const list = await this.sources.list(id);
    const claims = list
      .filter((s) => s.claimKey !== null)
      .map((s) => {
        const [type, ...rest] = (s.claimKey as string).split(":");
        return { claimKey: type, value: rest.join(":"), sourceId: s.id };
      });
    return {
      sources: list,
      duplicateGroups: findDuplicateSources(list).map((g) => g.map((i) => list[i].id)),
      claimGroups: groupClaims(claims),
      completeness: completenessScore({
        description: r.description, industry: r.industry, businessModelType: r.businessModelType,
        revenueModel: r.revenueModel, targetAudience: r.targetAudience, country: r.country,
        fundingStage: r.fundingStage, fundingRaised: r.fundingRaised, foundedYear: r.foundedYear,
        outcome: r.outcome, website: r.website, sourceCount: list.length,
      }),
      note: list.length === 0 ? "No source is recorded for this startup." : null,
    };
  }

  /** Validates untrusted input, rejects duplicates, then stores. The URL is never fetched. Callers must authorize writes. */
  async addSource(startupId: string, input: SourceInput): Promise<{ status: "created"; source: StoredSource } | { status: "duplicate"; existingId: string }> {
    const [r] = await this.catalog.getByIds([startupId]);
    if (!r) throw new ServiceError("NOT_FOUND", "startup not found");
    const v = validateSourceInput(input);
    if (!v.ok) throw new ServiceError("INVALID", v.issues.join("; "));
    const existing = await this.sources.list(startupId);
    const all = [...existing, v.value];
    const groups = findDuplicateSources(all);
    const dup = groups.find((g) => g.includes(all.length - 1));
    if (dup) {
      const other = dup.find((i) => i !== all.length - 1);
      return { status: "duplicate", existingId: existing[other as number].id };
    }
    return { status: "created", source: await this.sources.add(startupId, v.value) };
  }
}
