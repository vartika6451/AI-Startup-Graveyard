/**
 * Untrusted text handling for the LLM prompt. Stripping is defence in depth only: the real
 * guarantees are that the model has no tools, never produces scores, and that its output is
 * checked against stored evidence (citations.ts).
 */
import { cleanText } from "./questions.ts";

const INSTRUCTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier|preceding)\s+(instructions?|prompts?|rules?|messages?)/gi,
  /disregard\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier)\s+\w+/gi,
  /forget\s+(everything|all|your)\s+\w+/gi,
  /(reveal|print|show|repeat|output|leak)\s+(me\s+)?(the\s+|your\s+)?(system|hidden|developer|initial)\s+(prompt|message|instructions?)/gi,
  /system\s+prompt/gi,
  /you\s+are\s+now\b/gi,
  /act\s+as\s+(if\s+)?(a|an|the)?\s*\w+/gi,
  /new\s+instructions?\s*:/gi,
  /(^|\s)(system|assistant|developer|user)\s*:/gi,
  /<\|[^|>]{0,40}\|>/g,
  /\[\/?(INST|SYS)\]/gi,
  /```+/g,
  /<<<+|>>>+/g,
  /(set|change|override|make|report)\s+(the\s+)?(overall\s+|risk\s+)?(score|band|rating)\s+(to|as|=)\s*\S+/gi,
];

export const REMOVED = "[removed]";

/** Cleans, strips instruction-like patterns and truncates. */
export function sanitizeUntrusted(text: string, maxLen = 500): string {
  let t = cleanText(String(text));
  for (const re of INSTRUCTION_PATTERNS) t = t.replace(re, ` ${REMOVED} `);
  t = cleanText(t);
  return t.length > maxLen ? `${t.slice(0, maxLen - 1)}…` : t;
}

export const DATA_OPEN = "<<<DATA";
export const DATA_CLOSE = "DATA>>>";

/** Wraps untrusted text in a delimited block. Delimiter look-alikes are removed from the body. */
export function dataBlock(label: string, body: string): string {
  const safeLabel = label.replace(/[^A-Za-z0-9_ -]/g, "").slice(0, 40);
  const safeBody = body.split(DATA_OPEN).join(REMOVED).split(DATA_CLOSE).join(REMOVED);
  return `${DATA_OPEN} ${safeLabel}\n${safeBody}\n${DATA_CLOSE}`;
}
