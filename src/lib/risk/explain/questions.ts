/**
 * Allowlist of explanation questions. A request names one of these ids. FREE_TEXT carries a
 * bounded user string that is treated as untrusted data, never as an instruction.
 */
import { ServiceError } from "../../intelligence/services/errors.ts";

export const QUESTION_IDS = [
  "WHY_SCORE",
  "TOP_RISKS",
  "EVIDENCE",
  "REDUCE_RISK",
  "MISSING_DATA",
  "SIMILAR_FAILURES",
  "CONFIDENCE",
  "FIRST_STEPS",
  "FREE_TEXT",
] as const;
export type QuestionId = (typeof QUESTION_IDS)[number];

export const QUESTION_TEXT: Record<Exclude<QuestionId, "FREE_TEXT">, string> = {
  WHY_SCORE: "Why did this idea receive this risk score?",
  TOP_RISKS: "What are the biggest risks?",
  EVIDENCE: "What evidence supports the main risks?",
  REDUCE_RISK: "What would reduce the risk the most?",
  MISSING_DATA: "What is unknown or missing, and what would resolve it?",
  SIMILAR_FAILURES: "Which similar startups shut down, and what do stored sources say about why?",
  CONFIDENCE: "How confident is this assessment?",
  FIRST_STEPS: "What should be done first?",
};

export const FREE_TEXT_MAX = 500;

export interface ResolvedQuestion {
  id: QuestionId;
  /** Allowlisted text, or the cleaned free text. Free text is data. */
  text: string;
}

/** Removes control characters and collapses whitespace. */
export function cleanText(s: string): string {
  return s.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
}

export function resolveQuestion(input: { question: string; text?: string }): ResolvedQuestion {
  if (!(QUESTION_IDS as readonly string[]).includes(input.question)) throw new ServiceError("INVALID", "unknown question");
  const id = input.question as QuestionId;
  if (id !== "FREE_TEXT") return { id, text: QUESTION_TEXT[id] };
  const t = typeof input.text === "string" ? cleanText(input.text) : "";
  if (t === "") throw new ServiceError("INVALID", "text is required for FREE_TEXT");
  if (t.length > FREE_TEXT_MAX) throw new ServiceError("INVALID", `text must be at most ${FREE_TEXT_MAX} characters`);
  return { id, text: t };
}
