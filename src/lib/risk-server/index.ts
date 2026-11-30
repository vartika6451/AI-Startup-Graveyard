/**
 * Composition root for the Predictive Risk Engine. UNCOMPILED. Routes import from here.
 * Startup reads go through the Feature 01 adapters in src/lib/intelligence-server.
 */
import { ConcurrencyGate } from "../intelligence/guarded-provider";
import { resolveConfig } from "../risk/config";
import type { RiskConfig } from "../risk/config";
import { ExplanationService } from "../risk/explain/service";
import { GuardedLlmProvider, llmProviderFromEnv } from "../risk/explain/provider";
import type { LlmProvider } from "../risk/explain/provider";
import { RiskAssessmentService } from "../risk/services/risk-assessment-service";
import { catalogRepo, evidenceService, matchingService, outcomeService } from "../intelligence-server";
import { prisma } from "@/lib/db";
import { prismaAssessmentRepo, prismaScenarioRepo, prismaSignalRepo } from "./assessment-repo";
import { featureOneHistoryProvider } from "./history-provider";

/** Server configuration. Request bodies cannot change it. */
let cfg: RiskConfig | undefined;
export function riskConfig(): RiskConfig {
  if (!cfg) cfg = resolveConfig();
  return cfg;
}

export function riskService(userId: string): RiskAssessmentService {
  const config = riskConfig();
  return new RiskAssessmentService({
    assessments: prismaAssessmentRepo(config),
    signals: prismaSignalRepo,
    scenarios: prismaScenarioRepo,
    history: featureOneHistoryProvider({ matching: matchingService(userId), outcomes: outcomeService(), catalog: catalogRepo() }),
    config,
  });
}

const MAX_CONCURRENT_LLM = 2;
const gate = new ConcurrencyGate(MAX_CONCURRENT_LLM);
let baseLlm: LlmProvider | undefined;

export function explanationService(userId: string): ExplanationService {
  if (!baseLlm) baseLlm = llmProviderFromEnv(process.env);
  const base = baseLlm;
  const guarded = new GuardedLlmProvider(base, {
    gate,
    timeoutMs: 20_000,
    // One AIUsage row per real call. Never stores prompts, text or keys. Failures are swallowed by the guard.
    onCall: async (u) => {
      await prisma.aIUsage.create({ data: { userId, provider: u.provider, model: u.model } });
    },
  });
  return new ExplanationService(guarded);
}

/** Feature 01 source records for a linked startup, as plain views. Null when the startup is unknown. */
export async function startupSources(startupId: string): Promise<Array<{ id: string; url: string; title: string | null; publisher: string | null }> | null> {
  const view = await evidenceService().forStartup(startupId);
  if (!view) return null;
  return view.sources.slice(0, 20).map((s) => ({ id: s.id, url: s.url, title: s.title ?? null, publisher: s.publisher ?? null }));
}

export async function startupExists(startupId: string): Promise<boolean> {
  const [r] = await catalogRepo().getByIds([startupId]);
  return Boolean(r);
}
