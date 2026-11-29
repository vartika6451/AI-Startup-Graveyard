/**
 * Returns a same-origin path that is safe to redirect to, or the fallback.
 * Rejects absolute URLs, protocol-relative URLs (//host), backslash tricks and
 * control characters.
 */
export function safeRedirectPath(candidate: string | null | undefined, fallback = "/dashboard"): string {
  if (!candidate) return fallback;
  if (!candidate.startsWith("/")) return fallback;
  if (candidate.startsWith("//") || candidate.includes("\\")) return fallback;
  for (let i = 0; i < candidate.length; i++) {
    const code = candidate.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return fallback;
  }
  return candidate;
}
