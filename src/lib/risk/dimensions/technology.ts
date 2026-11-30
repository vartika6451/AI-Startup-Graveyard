import type { RiskInput } from "../input.ts";
import type { DimensionResult } from "../types.ts";
import { Acc, val } from "./shared.ts";

/**
 * G. Technology. Required: at least one technology input. Base 20. Maturity EXPERIMENTAL +30,
 * EMERGING +15. Infrastructure scalability +15 * (1 - value). Vendor dependency +15 * value.
 * Tech debt +15 * value. Security and privacy exposure +15 * value. AI model dependency +12 * value.
 * IP concern +10. Obsolescence risk +15 * value. Clamped 0 to 100.
 */
export function scoreTechnology(input: RiskInput, prior: number): DimensionResult {
  const a = new Acc("TECHNOLOGY");
  const t = input.technology;
  const keys = ["maturity", "infraScalability", "vendorDependency", "techDebtLevel", "securityExposure", "aiModelDependency", "ipConcern", "obsolescenceRisk"] as const;
  if (!t || keys.every((k) => val(t[k]) === undefined)) {
    return a.insufficient(prior, keys.map((k) => `technology.${k}`), "No technology data. Technology risk is unknown, not low.");
  }
  a.add("BASE", "Baseline", 20);
  const mat = a.use("technology.maturity", t.maturity, 30);
  if (mat !== undefined) {
    a.add("MATURITY", `Technology maturity ${mat}`, { EXPERIMENTAL: 30, EMERGING: 15, ESTABLISHED: 0 }[mat]);
    if (mat === "EXPERIMENTAL") a.mitigate("Prototype the riskiest technical assumption before committing to the full build.", 1);
  }
  const infra = a.use("technology.infraScalability", t.infraScalability, 15);
  if (infra !== undefined) a.add("INFRA_SCALABILITY", `Infrastructure scalability ${Math.round(infra * 100)}%`, 15 * (1 - infra));
  const vendor = a.use("technology.vendorDependency", t.vendorDependency, 15);
  if (vendor !== undefined) {
    a.add("VENDOR_DEPENDENCY", `Vendor dependency ${Math.round(vendor * 100)}%`, 15 * vendor);
    if (vendor >= 0.6) a.mitigate("Keep an exit path for critical vendors, such as a second supplier or an abstraction layer.", 2);
  }
  const debt = a.use("technology.techDebtLevel", t.techDebtLevel, 15);
  if (debt !== undefined) a.add("TECH_DEBT", `Tech debt ${Math.round(debt * 100)}%`, 15 * debt);
  const sec = a.use("technology.securityExposure", t.securityExposure, 15);
  if (sec !== undefined) {
    a.add("SECURITY_EXPOSURE", `Data security and privacy exposure ${Math.round(sec * 100)}%`, 15 * sec);
    if (sec >= 0.6) a.mitigate("Threat model the data flows and add access control, encryption and audit logging.", 1);
  }
  const ai = a.use("technology.aiModelDependency", t.aiModelDependency, 12);
  if (ai !== undefined) a.add("AI_MODEL_DEPENDENCY", `AI model dependency ${Math.round(ai * 100)}%`, 12 * ai);
  const ip = a.use("technology.ipConcern", t.ipConcern, 10);
  if (ip) {
    a.add("IP_CONCERN", "Intellectual property concern", 10);
    a.mitigate("Get an IP review of licences and freedom to operate.", 2);
  }
  const obs = a.use("technology.obsolescenceRisk", t.obsolescenceRisk, 15);
  if (obs !== undefined) a.add("OBSOLESCENCE", `Obsolescence risk ${Math.round(obs * 100)}%`, 15 * obs);
  return a.scored();
}
