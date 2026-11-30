/**
 * Rule-based business model classifier. It reads descriptive text and reports which model
 * signals appear. It makes no claim about why any company succeeded or failed.
 *
 * Scoring: each rule lists signals (regexes over cleaned text). A type with two or more
 * distinct signals is "strong", with exactly one it is "weak". One strong type wins. Two or
 * more strong types give HYBRID with the components listed. Only weak signals give the best
 * weak type(s) at low confidence. No signal gives UNKNOWN. Nothing is inferred beyond text.
 */
import { cleanText } from "./normalize.ts";
import type { BusinessModelType } from "./taxonomy.ts";

type ConcreteType = Exclude<BusinessModelType, "HYBRID" | "UNKNOWN">;

const RULES: ReadonlyArray<{ type: ConcreteType; signals: ReadonlyArray<readonly [string, RegExp]> }> = [
  { type: "SAAS", signals: [
    ["saas", /\bsaas\b/], ["software as a service", /software as a service/],
    ["cloud software", /\bcloud[- ](based )?(software|platform)\b/], ["dashboard", /\bdashboards?\b/],
    ["per-seat pricing", /\bper[- ]seat\b/],
  ] },
  { type: "MARKETPLACE", signals: [
    ["marketplace", /\bmarketplaces?\b/], ["connects buyers and sellers", /\b(buyers? and sellers?|sellers? and buyers?)\b/],
    ["two-sided", /\btwo[- ]sided\b/], ["supply and demand", /\bsupply and demand\b/],
    ["connects providers", /\bconnects? .{0,40}(providers?|vendors?|hosts?|freelancers?)\b/],
  ] },
  { type: "SUBSCRIPTION", signals: [
    ["subscription", /\bsubscriptions?\b/], ["monthly fee", /\b(monthly|annual) (fee|plan|membership)\b/],
    ["membership", /\bmembership\b/], ["recurring revenue", /\brecurring (revenue|billing)\b/],
  ] },
  { type: "ADVERTISING", signals: [
    ["advertising", /\badvertis(ing|ers?|ements?)\b/], ["ad-supported", /\bad[- ]supported\b/],
    ["sponsorship", /\bsponsor(ship|ships|ed)\b/], ["ad revenue", /\bad revenue\b/],
  ] },
  { type: "TRANSACTION_FEE", signals: [
    ["transaction fee", /\btransaction (fees?|commissions?)\b/], ["commission", /\bcommissions?\b/],
    ["percentage of each transaction", /\bpercentage (of|per) (each )?(transaction|sale|payment)s?\b/],
    ["take rate", /\btake rate\b/], ["interchange", /\binterchange\b/],
  ] },
  { type: "FREEMIUM", signals: [
    ["freemium", /\bfreemium\b/], ["free tier", /\bfree (tier|plan|version)\b/],
    ["premium upgrade", /\bpremium (tier|plan|upgrade|features?)\b/],
  ] },
  { type: "HARDWARE", signals: [
    ["hardware", /\bhardware\b/], ["device", /\b(device|devices|gadget|wearable)\b/],
    ["manufacturing", /\bmanufactur(e|ing|ed)\b/], ["sensor", /\bsensors?\b/],
  ] },
  { type: "ECOMMERCE", signals: [
    ["e-commerce", /\be-?commerce\b/], ["online store", /\bonline (store|shop|retail)\b/],
    ["direct-to-consumer", /\b(direct[- ]to[- ]consumer|dtc)\b/], ["flash sales", /\bflash sales?\b/],
    ["sells products", /\bsells? (products|goods)\b/],
  ] },
  { type: "ON_DEMAND", signals: [
    ["on-demand", /\bon[- ]demand\b/], ["gig workers", /\b(gig|contractors?|independent workers?)\b/],
    ["book a service", /\b(book|schedule|hire) (a |an )?(cleaner|driver|ride|service|professional)s?\b/],
  ] },
  { type: "API_PLATFORM", signals: [
    ["api", /\bapis?\b/], ["developer platform", /\bdevelopers? (platform|tools?)\b/],
    ["sdk", /\bsdks?\b/], ["usage-based pricing", /\b(usage|pay)[- ](based|per[- ]use)\b/],
  ] },
  { type: "LICENSING", signals: [
    ["licensing", /\blicen[sc](e|es|ing|ed)\b/], ["royalty", /\broyalt(y|ies)\b/],
    ["patent", /\bpatents?\b/],
  ] },
  { type: "SERVICES", signals: [
    ["consulting", /\bconsult(ing|ancy|ants?)\b/], ["professional services", /\b(professional|managed) services\b/],
    ["agency", /\bagency\b/], ["done-for-you", /\bdone[- ]for[- ]you\b/],
  ] },
  { type: "ENTERPRISE_SALES", signals: [
    ["enterprise customers", /\benterprises?\b/], ["b2b", /\bb2b\b/],
    ["sales team", /\b(sales team|enterprise sales|sales cycle)\b/], ["contracts", /\b(annual|multi-year) contracts?\b/],
  ] },
];

export type BusinessModelConfidence = "none" | "low" | "medium" | "high";

export interface MatchedSignal {
  type: BusinessModelType;
  signal: string;
}

export interface BusinessModelClassification {
  /** Component types. For HYBRID the strong components; for UNKNOWN exactly ["UNKNOWN"]. */
  types: BusinessModelType[];
  /** HYBRID when several strong types, otherwise the single type. */
  primary: BusinessModelType;
  confidence: BusinessModelConfidence;
  matchedSignals: MatchedSignal[];
}

export function classifyBusinessModel(input: unknown): BusinessModelClassification {
  const text = cleanText(input);
  const matched: MatchedSignal[] = [];
  const counts = new Map<ConcreteType, number>();
  if (text !== "") {
    for (const rule of RULES) {
      for (const [name, re] of rule.signals) {
        if (re.test(text)) {
          matched.push({ type: rule.type, signal: name });
          counts.set(rule.type, (counts.get(rule.type) ?? 0) + 1);
        }
      }
    }
  }
  if (counts.size === 0) {
    return { types: ["UNKNOWN"], primary: "UNKNOWN", confidence: "none", matchedSignals: [] };
  }
  const order = RULES.map((r) => r.type);
  const strong = order.filter((t) => (counts.get(t) ?? 0) >= 2);
  if (strong.length >= 2) {
    return { types: strong, primary: "HYBRID", confidence: "medium", matchedSignals: matched };
  }
  if (strong.length === 1) {
    const n = counts.get(strong[0]) ?? 0;
    return { types: strong, primary: strong[0], confidence: n >= 3 ? "high" : "medium", matchedSignals: matched };
  }
  // Only single-signal types. Report them all, in rule order, at low confidence.
  const weak = order.filter((t) => counts.has(t));
  return {
    types: weak,
    primary: weak.length === 1 ? weak[0] : "HYBRID",
    confidence: "low",
    matchedSignals: matched,
  };
}
