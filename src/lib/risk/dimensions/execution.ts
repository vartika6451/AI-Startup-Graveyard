import { fieldConfidence } from "../input.ts";
import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, val } from "./shared.ts";

/**
 * H. Execution and team. Required: any of teamSize, founderExperienceYears, hasTechnicalFounder,
 * plannedLaunchMonths. Base 30. Team of 1 +20, team of 2 +5. Founder experience <2y +20, <5y +10.
 * No technical founder +15. Planned launch >18 months +15, >12 months +8.
 */
export function scoreExecution(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("EXECUTION");
  const e = input.execution;
  const size = val(e?.teamSize);
  const exp = val(e?.founderExperienceYears);
  const tech = val(e?.hasTechnicalFounder);
  const launch = val(e?.plannedLaunchMonths);
  if (size === undefined && exp === undefined && tech === undefined && launch === undefined) {
    return a.insufficient(prior, ["execution.teamSize", "execution.founderExperienceYears", "execution.hasTechnicalFounder", "execution.plannedLaunchMonths"], "Team and execution data unknown.");
  }
  a.add("BASE", "Baseline", 30);
  if (size !== undefined) a.add("TEAM_SIZE", `Team size ${size}`, size <= 1 ? 20 : size === 2 ? 5 : 0);
  else a.missing.push("execution.teamSize");
  if (exp !== undefined) a.add("EXPERIENCE", `Founder experience ${exp} years`, exp < 2 ? 20 : exp < 5 ? 10 : 0);
  else a.missing.push("execution.founderExperienceYears");
  if (tech !== undefined) {
    a.add("TECH_FOUNDER", tech ? "Technical founder present" : "No technical founder", tech ? 0 : 15);
    if (!tech) a.mitigate("Add a technical co-founder or a trusted technical advisor.", 2);
  } else a.missing.push("execution.hasTechnicalFounder");
  if (launch !== undefined) {
    a.add("LAUNCH_TIME", `Planned launch in ${launch} months`, launch > 18 ? 15 : launch > 12 ? 8 : 0);
    if (launch > 12) a.mitigate("Cut scope to ship a first version in under 12 months.", 2);
  } else a.missing.push("execution.plannedLaunchMonths");
  return a.scored(fieldConfidence([e?.teamSize, e?.founderExperienceYears, e?.hasTechnicalFounder, e?.plannedLaunchMonths], 4));
}
