import { fieldConfidence } from "../input.ts";
import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, val } from "./shared.ts";

/**
 * G. Regulatory and compliance exposure. Required: any of regulatedSector, licensesRequired,
 * dataSensitivity. Base 10. Regulated sector +40. Licenses +8 each (cap 24). Data PERSONAL +8,
 * SENSITIVE +20. Countries planned beyond 1: +3 each (cap 15).
 */
export function scoreRegulatory(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("REGULATORY");
  const r = input.regulatory;
  const reg = val(r?.regulatedSector);
  const lic = val(r?.licensesRequired);
  const ds = val(r?.dataSensitivity);
  const countries = val(r?.countriesPlanned);
  if (reg === undefined && lic === undefined && ds === undefined) {
    return a.insufficient(prior, ["regulatory.regulatedSector", "regulatory.licensesRequired", "regulatory.dataSensitivity"], "Regulatory exposure unknown.");
  }
  a.add("BASE", "Baseline", 10);
  if (reg) {
    a.add("REGULATED_SECTOR", "Operates in a regulated sector", 40);
    a.mitigate("Get regulatory counsel early and map required approvals before building.", 1);
  } else if (reg === undefined) a.missing.push("regulatory.regulatedSector");
  if (lic !== undefined && lic > 0) a.add("LICENSES", `${lic} licenses required`, Math.min(24, 8 * lic));
  if (ds === "PERSONAL") a.add("PERSONAL_DATA", "Handles personal data", 8);
  if (ds === "SENSITIVE") {
    a.add("SENSITIVE_DATA", "Handles sensitive data", 20);
    a.mitigate("Plan security and privacy controls (access control, retention, audit) from the start.", 1);
  }
  if (countries !== undefined && countries > 1) a.add("MULTI_COUNTRY", `${countries} countries planned`, Math.min(15, 3 * (countries - 1)));
  return a.scored(fieldConfidence([r?.regulatedSector, r?.licensesRequired, r?.dataSensitivity], 3));
}
