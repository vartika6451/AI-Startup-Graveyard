import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, addHistory, val } from "./shared.ts";

/**
 * D. Competition. Required: at least one competition input. Zero competitors is not assumed.
 * Base 20. Competitor count: 0 -> 0, 1-3 -> +10, 4-10 -> +25, >10 -> +40. Incumbent dominance +40 * value.
 * Direct competitors >=3 +8, 1-2 +3. Indirect >=5 +4. Substitutes >=3 +8, 1-2 +4.
 * Leader strength +12 * value. Pricing pressure +10 * value. Defensibility +15 * (1 - value).
 * New entrants per year >=3 +8, 1-2 +4. Clamped 0 to 100.
 */
export function scoreCompetition(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("COMPETITION");
  const c = input.competition;
  const keys = ["competitorCount", "incumbentDominance", "directCompetitorCount", "indirectCompetitorCount", "substituteCount", "leaderStrength", "pricingPressure", "defensibility", "newEntrantsPerYear"] as const;
  if (!c || keys.every((k) => val(c[k]) === undefined)) {
    return a.insufficient(prior, keys.map((k) => `competition.${k}`), "No competition data. Zero competitors is not assumed.");
  }
  a.add("BASE", "Baseline competition risk", 20);
  const count = a.use("competition.competitorCount", c.competitorCount);
  if (count !== undefined) {
    const pts = count === 0 ? 0 : count <= 3 ? 10 : count <= 10 ? 25 : 40;
    a.add("COMPETITOR_COUNT", `${count} known competitors`, pts);
    if (count === 0) a.warnings.push("Zero competitors can mean no market. Verify demand.");
    if (pts >= 25) a.mitigate("Define a narrow wedge that incumbents under-serve and test it with paying customers.", 1);
  }
  const dom = a.use("competition.incumbentDominance", c.incumbentDominance);
  if (dom !== undefined) {
    a.add("INCUMBENT_DOMINANCE", `Incumbents hold ${Math.round(dom * 100)}% of the market`, 40 * dom);
    if (dom >= 0.6) a.mitigate("Plan distribution that avoids head-on competition with dominant incumbents.", 1);
  }
  const direct = a.use("competition.directCompetitorCount", c.directCompetitorCount);
  if (direct !== undefined && direct > 0) a.add("DIRECT_COMPETITORS", `${direct} direct competitors`, direct >= 3 ? 8 : 3);
  const indirect = a.use("competition.indirectCompetitorCount", c.indirectCompetitorCount);
  if (indirect !== undefined && indirect >= 5) a.add("INDIRECT_COMPETITORS", `${indirect} indirect competitors`, 4);
  const subs = a.use("competition.substituteCount", c.substituteCount);
  if (subs !== undefined && subs > 0) a.add("SUBSTITUTES", `${subs} substitutes`, subs >= 3 ? 8 : 4);
  const leader = a.use("competition.leaderStrength", c.leaderStrength);
  if (leader !== undefined) a.add("LEADER_STRENGTH", `Market leader strength ${Math.round(leader * 100)}%`, 12 * leader);
  const price = a.use("competition.pricingPressure", c.pricingPressure);
  if (price !== undefined) a.add("PRICING_PRESSURE", `Pricing pressure ${Math.round(price * 100)}%`, 10 * price);
  const def = a.use("competition.defensibility", c.defensibility);
  if (def !== undefined) {
    a.add("DEFENSIBILITY", `Defensibility ${Math.round(def * 100)}%`, 15 * (1 - def));
    if (def < 0.4) a.mitigate("Build a defensible edge such as data, integrations or switching costs.", 2);
  }
  const ent = a.use("competition.newEntrantsPerYear", c.newEntrantsPerYear);
  if (ent !== undefined && ent > 0) a.add("NEW_ENTRANTS", `${ent} new entrants a year`, ent >= 3 ? 8 : 4);
  addHistory(a, input);
  return a.scored(prior);
}
