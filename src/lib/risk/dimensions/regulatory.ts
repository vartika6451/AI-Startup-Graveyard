import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, val } from "./shared.ts";

/**
 * H. Regulatory and external. Required: any of regulatedSector, licensesRequired, dataSensitivity,
 * macroExposure, supplyChainExposure, politicalExposure. Base 10. Regulated sector +40.
 * Licenses +8 each (cap 24). Data PERSONAL +8, SENSITIVE +20. Countries planned beyond 1: +3 each
 * (cap 15). Macro, supply chain and political exposure +10 * value each.
 */
export function scoreRegulatory(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("REGULATORY");
  const r = input.regulatory;
  const core = ["regulatedSector", "licensesRequired", "dataSensitivity", "macroExposure", "supplyChainExposure", "politicalExposure"] as const;
  if (!r || core.every((k) => val(r[k]) === undefined)) {
    return a.insufficient(prior, core.map((k) => `regulatory.${k}`), "Regulatory and external exposure unknown.");
  }
  a.add("BASE", "Baseline", 10);
  const reg = a.use("regulatory.regulatedSector", r.regulatedSector, 40);
  if (reg) {
    a.add("REGULATED_SECTOR", "Operates in a regulated sector", 40);
    a.mitigate("Get regulatory counsel early and map required approvals before building.", 1);
  }
  const lic = a.use("regulatory.licensesRequired", r.licensesRequired, 24);
  if (lic !== undefined && lic > 0) a.add("LICENSES", `${lic} licenses required`, Math.min(24, 8 * lic));
  const ds = a.use("regulatory.dataSensitivity", r.dataSensitivity, 20);
  if (ds === "PERSONAL") a.add("PERSONAL_DATA", "Handles personal data", 8);
  if (ds === "SENSITIVE") {
    a.add("SENSITIVE_DATA", "Handles sensitive data", 20);
    a.mitigate("Plan security and privacy controls (access control, retention, audit) from the start.", 1);
  }
  const countries = a.use("regulatory.countriesPlanned", r.countriesPlanned, 15);
  if (countries !== undefined && countries > 1) a.add("MULTI_COUNTRY", `${countries} countries planned`, Math.min(15, 3 * (countries - 1)));
  const macro = a.use("regulatory.macroExposure", r.macroExposure, 10);
  if (macro !== undefined) a.add("MACRO_EXPOSURE", `Macroeconomic exposure ${Math.round(macro * 100)}%`, 10 * macro);
  const sc = a.use("regulatory.supplyChainExposure", r.supplyChainExposure, 10);
  if (sc !== undefined) a.add("SUPPLY_CHAIN_EXPOSURE", `Supply chain exposure ${Math.round(sc * 100)}%`, 10 * sc);
  const pol = a.use("regulatory.politicalExposure", r.politicalExposure, 10);
  if (pol !== undefined) a.add("POLITICAL_EXPOSURE", `Political exposure ${Math.round(pol * 100)}%`, 10 * pol);
  return a.scored();
}
