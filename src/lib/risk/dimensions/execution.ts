import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, addHistory, val } from "./shared.ts";

/**
 * F. Execution. Assesses plan and team capability as a whole. It makes no judgment about any
 * individual founder. Required: at least one execution input. Base 30. Team of 1 +20, team of 2 +5.
 * Team experience <2y +20, <5y +10. No technical lead +15. Planned launch >18 months +15, >12 +8.
 * Hiring difficulty +10 * value. Operational complexity +15 * value. Key person dependency +15 * value.
 * Scaling readiness +10 * (1 - value). Bottlenecks >=3 +10, 1-2 +5.
 */
export function scoreExecution(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("EXECUTION");
  const e = input.execution;
  const keys = ["teamSize", "teamExperienceYears", "hasTechnicalLead", "plannedLaunchMonths", "hiringDifficulty", "operationalComplexity", "keyPersonDependency", "scalingReadiness", "bottleneckCount"] as const;
  if (!e || keys.every((k) => val(e[k]) === undefined)) {
    return a.insufficient(prior, keys.map((k) => `execution.${k}`), "Team and execution data unknown.");
  }
  a.add("BASE", "Baseline", 30);
  const size = a.use("execution.teamSize", e.teamSize, 20);
  if (size !== undefined) a.add("TEAM_SIZE", `Team size ${size}`, size <= 1 ? 20 : size === 2 ? 5 : 0);
  const exp = a.use("execution.teamExperienceYears", e.teamExperienceYears, 20);
  if (exp !== undefined) a.add("EXPERIENCE", `Team relevant experience ${exp} years`, exp < 2 ? 20 : exp < 5 ? 10 : 0);
  const tech = a.use("execution.hasTechnicalLead", e.hasTechnicalLead, 15);
  if (tech !== undefined) {
    a.add("TECH_LEAD", tech ? "Technical lead present" : "No technical lead", tech ? 0 : 15);
    if (!tech) a.mitigate("Add a technical co-founder or a trusted technical advisor.", 2);
  }
  const launch = a.use("execution.plannedLaunchMonths", e.plannedLaunchMonths, 15);
  if (launch !== undefined) {
    a.add("LAUNCH_TIME", `Planned launch in ${launch} months`, launch > 18 ? 15 : launch > 12 ? 8 : 0);
    if (launch > 12) a.mitigate("Cut scope to ship a first version in under 12 months.", 2);
  }
  const hire = a.use("execution.hiringDifficulty", e.hiringDifficulty, 10);
  if (hire !== undefined) a.add("HIRING", `Hiring difficulty ${Math.round(hire * 100)}%`, 10 * hire);
  const ops = a.use("execution.operationalComplexity", e.operationalComplexity, 15);
  if (ops !== undefined) {
    a.add("OPERATIONAL_COMPLEXITY", `Operational complexity ${Math.round(ops * 100)}%`, 15 * ops);
    if (ops >= 0.7) a.mitigate("Reduce operational scope for the first release and add steps only after they are proven.", 2);
  }
  const key = a.use("execution.keyPersonDependency", e.keyPersonDependency, 15);
  if (key !== undefined) {
    a.add("KEY_PERSON_DEPENDENCY", `Plan depends on few people ${Math.round(key * 100)}%`, 15 * key);
    if (key >= 0.6) a.mitigate("Document critical processes and spread ownership across more than one person.", 2);
  }
  const scale = a.use("execution.scalingReadiness", e.scalingReadiness, 10);
  if (scale !== undefined) a.add("SCALING_READINESS", `Scaling readiness ${Math.round(scale * 100)}%`, 10 * (1 - scale));
  const bn = a.use("execution.bottleneckCount", e.bottleneckCount, 10);
  if (bn !== undefined && bn > 0) a.add("BOTTLENECKS", `${bn} known bottlenecks`, bn >= 3 ? 10 : 5);
  addHistory(a, input);
  return a.scored();
}
