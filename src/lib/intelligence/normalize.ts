/**
 * Text normalisation for matching. All input is untrusted. The output is only ever used as
 * in-memory tokens for scoring. It is never interpolated into SQL or into an LLM prompt.
 */

export const MAX_NORMALIZED_LENGTH = 5000;

const STOPWORDS: ReadonlySet<string> = new Set([
  "a", "about", "after", "all", "also", "an", "and", "any", "are", "as", "at", "be", "been",
  "but", "by", "can", "for", "from", "has", "have", "how", "i", "if", "in", "into", "is", "it",
  "its", "of", "on", "or", "our", "so", "such", "that", "the", "their", "them", "then", "there",
  "these", "they", "this", "to", "us", "was", "we", "were", "what", "when", "which", "who",
  "will", "with", "you", "your",
]);

// Control characters except tab/newline (which become spaces later), plus zero-width and
// bidi override characters that can hide content.
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;
const SCRIPT_STYLE_RE = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const TAG_RE = /<\/?[a-z!][^>]*>/gi;

/** Light suffix stemmer. Deterministic and intentionally conservative. */
export function stem(word: string): string {
  let w = word;
  if (w.length > 5 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 6 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 5 && w.endsWith("ed")) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith("es") && /(s|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  return w;
}

/** Cleans text: NFKC, strip control chars and HTML, lowercase, collapse whitespace, truncate. */
export function cleanText(input: unknown, maxLength: number = MAX_NORMALIZED_LENGTH): string {
  if (typeof input !== "string") return "";
  // Truncate before heavy work so very large inputs cannot cost much.
  let s = input.length > maxLength * 4 ? input.slice(0, maxLength * 4) : input;
  s = s.normalize("NFKC");
  s = s.replace(CONTROL_RE, "");
  s = s.replace(SCRIPT_STYLE_RE, " ").replace(TAG_RE, " ");
  s = s.toLowerCase().replace(/\s+/g, " ").trim();
  if (s.length > maxLength) s = s.slice(0, maxLength).trim();
  return s;
}

/** Tokens: letters and digits only (any script), stopwords removed, stemmed. Order preserved. */
export function tokenize(input: unknown, maxLength: number = MAX_NORMALIZED_LENGTH): string[] {
  const cleaned = cleanText(input, maxLength);
  if (cleaned === "") return [];
  const raw = cleaned.split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 0);
  const out: string[] = [];
  for (const t of raw) {
    if (STOPWORDS.has(t)) continue;
    if (t.length < 2 && !/\p{N}/u.test(t)) continue;
    out.push(stem(t));
  }
  return out;
}

export function tokenSet(input: unknown, maxLength?: number): Set<string> {
  return new Set(tokenize(input, maxLength));
}

export interface NormalizedText {
  text: string;
  tokens: string[];
  truncated: boolean;
}

export function normalizeText(input: unknown, maxLength: number = MAX_NORMALIZED_LENGTH): NormalizedText {
  const raw = typeof input === "string" ? input : "";
  const text = cleanText(raw, maxLength);
  return { text, tokens: tokenize(raw, maxLength), truncated: raw.length > maxLength };
}

/** Token Jaccard similarity of two texts in [0,1]. 0 when either has no tokens. */
export function tokenJaccard(a: unknown, b: unknown): number {
  const sa = tokenSet(a);
  const sb = tokenSet(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let shared = 0;
  for (const t of sa) if (sb.has(t)) shared++;
  return shared / (sa.size + sb.size - shared);
}
