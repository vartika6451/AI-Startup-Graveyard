/**
 * Output validation for model text. A claim survives only if it cites evidence ids that are in
 * the retrieved set, quotes no number that is absent from the context, states no score other
 * than an engine score, and does not echo the system prompt. Anything else is dropped.
 */
import type { ExplainContext } from "./context.ts";
import { normNum, numberTokens } from "./context.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";
import { REMOVED, sanitizeUntrusted } from "./sanitize.ts";

export interface Claim {
  text: string;
  evidenceIds: string[];
}

export const MAX_CLAIMS = 8;
export const MAX_CLAIM_CHARS = 600;
export const MAX_RAW_CHARS = 20_000;

/** Parses {"claims":[{"text","evidence"}]}. Returns [] for anything malformed. */
export function parseClaims(raw: string): Claim[] {
  if (typeof raw !== "string" || raw.length > MAX_RAW_CHARS) return [];
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  let obj: unknown;
  try {
    obj = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return [];
  }
  const list = (obj as { claims?: unknown })?.claims;
  if (!Array.isArray(list)) return [];
  const out: Claim[] = [];
  for (const c of list.slice(0, MAX_CLAIMS * 2)) {
    const text = (c as { text?: unknown })?.text;
    const ev = (c as { evidence?: unknown })?.evidence;
    if (typeof text !== "string" || !Array.isArray(ev)) continue;
    out.push({ text, evidenceIds: ev.filter((e): e is string => typeof e === "string").slice(0, 10) });
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const PROMPT_WORDS = norm(SYSTEM_PROMPT).split(" ");

function echoesSystemPrompt(text: string): boolean {
  const t = ` ${norm(text)} `;
  for (let i = 0; i + 6 <= PROMPT_WORDS.length; i++) if (t.includes(` ${PROMPT_WORDS.slice(i, i + 6).join(" ")} `)) return true;
  return false;
}

/** Numbers stated as a score, band value or out-of-100 value. These must be engine scores. */
function scoreMentionsOk(text: string, ctx: ExplainContext): boolean {
  const res = [/(\d+(?:\.\d+)?)\s*(?:\/|out of)\s*100/gi, /score(?:\s+\w+){0,3}?\s+(?:of|is|was|to|at|=)\s*(\d+(?:\.\d+)?)/gi, /(\d+(?:\.\d+)?)\s*(?:risk\s+)?(?:score|index)/gi];
  for (const re of res) for (const m of text.matchAll(re)) if (!ctx.engineScores.has(normNum(m[1]))) return false;
  return true;
}

export interface CitationOutcome {
  claims: Claim[];
  dropped: number;
}

export function checkClaims(claims: readonly Claim[], ctx: ExplainContext): CitationOutcome {
  const known = new Set(ctx.evidence.map((e) => e.id));
  const kept: Claim[] = [];
  let dropped = 0;
  for (const c of claims) {
    const text = sanitizeUntrusted(c.text, MAX_CLAIM_CHARS);
    const ids = [...new Set(c.evidenceIds)];
    const ok =
      text !== "" &&
      // Instruction-like text in model output is rejected, not repaired.
      !text.includes(REMOVED) &&
      ids.length > 0 &&
      ids.every((id) => known.has(id)) &&
      numberTokens(text.replace(/\bE\d+\b/g, "")).every((n) => ctx.allowedNumbers.has(n)) &&
      scoreMentionsOk(text, ctx) &&
      !echoesSystemPrompt(c.text);
    if (!ok) {
      dropped += 1;
      continue;
    }
    if (kept.length < MAX_CLAIMS) kept.push({ text, evidenceIds: ids });
  }
  return { claims: kept, dropped };
}
