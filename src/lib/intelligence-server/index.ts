/**
 * Composition root for the Startup Intelligence Engine. UNCOMPILED. Routes import from here
 * so wiring (repos, embedding provider, weights, extractor) lives in one place.
 * Weights come only from server env (MATCHING_WEIGHTS_JSON, optional) and are validated.
 */
import type { CatalogRepo } from "../intelligence/types";
import { getEmbeddingProvider } from "../intelligence/embedding";
import type { EmbeddingProvider } from "../intelligence/embedding";
import { ConcurrencyGate, GuardedProvider } from "../intelligence/guarded-provider";
import { weightsFromEnv } from "../intelligence/matching";
import { BusinessModelService } from "../intelligence/services/business-model-service";
import { CompetitorService } from "../intelligence/services/competitor-service";
import { ComparisonService } from "../intelligence/services/comparison-service";
import { StartupDiscoveryService } from "../intelligence/services/discovery";
import { EvidenceService } from "../intelligence/services/evidence-service";
import { StartupMatchingService } from "../intelligence/services/matching-service";
import { OutcomeService } from "../intelligence/services/outcome-service";
import { SemanticSearchService } from "../intelligence/services/semantic-search";
import { getIdeaBreakdown } from "../services/analytics";
import { prismaCatalogRepo } from "./catalog-repo";
import { prismaEmbeddingStore, recordEmbeddingUsage } from "./embedding-repo";
import { prismaEventRepo, prismaSourceRepo } from "./evidence-repo";
import { prismaComparisonRepo, prismaHistoryRepo } from "./user-repos";

const MAX_CONCURRENT_EMBEDDINGS = 4;
const gate = new ConcurrencyGate(MAX_CONCURRENT_EMBEDDINGS);
let baseProvider: EmbeddingProvider | undefined;

function provider(): EmbeddingProvider {
  if (!baseProvider) baseProvider = getEmbeddingProvider(process.env);
  return baseProvider;
}

export function discoveryService(): StartupDiscoveryService {
  return new StartupDiscoveryService(prismaCatalogRepo, prismaHistoryRepo);
}

export function matchingService(userId: string): StartupMatchingService {
  const p = provider();
  const guarded = new GuardedProvider(p, { gate, onCall: () => recordEmbeddingUsage(userId, p) });
  return new StartupMatchingService({
    catalog: prismaCatalogRepo,
    semantic: new SemanticSearchService(guarded, prismaEmbeddingStore),
    // Reuses the existing keyword heuristic. It expects lower-case text.
    extractor: (text) => getIdeaBreakdown(text.toLowerCase()),
    weights: weightsFromEnv(process.env.MATCHING_WEIGHTS_JSON),
  });
}

export const competitorService = (): CompetitorService => new CompetitorService(prismaCatalogRepo);
export const businessModelService = (): BusinessModelService => new BusinessModelService(prismaCatalogRepo);
export const outcomeService = (): OutcomeService => new OutcomeService(prismaCatalogRepo, prismaEventRepo);
export const evidenceService = (): EvidenceService => new EvidenceService(prismaCatalogRepo, prismaSourceRepo);
export const comparisonService = (): ComparisonService => new ComparisonService(prismaCatalogRepo, prismaComparisonRepo);
export const catalogRepo = (): CatalogRepo => prismaCatalogRepo;
