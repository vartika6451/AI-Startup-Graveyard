/**
 * Shared URL checks for untrusted URLs (evidence sources) and configured URLs (embedding
 * base URL). Hostname based only: this module does no DNS resolution, so a public name that
 * resolves to a private address is NOT caught here. Never fetch user-supplied URLs server
 * side without an allowlist plus resolution-time checks.
 */

export function isPrivateIPv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast, reserved, broadcast
  return false;
}

export function isPrivateHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (host === "" || host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan")) return true;
  if (host.includes(":")) {
    // IPv6 literal. Reject loopback, unspecified, unique-local, link-local, mapped IPv4.
    if (host === "::1" || host === "::") return true;
    if (/^f[cd][0-9a-f]{2}:/.test(host)) return true;
    if (/^fe[89ab][0-9a-f]:/.test(host)) return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host);
    if (mapped) return isPrivateIPv4(mapped[1]);
    if (/^::ffff:/.test(host)) return true;
    return false;
  }
  if (isPrivateIPv4(host)) return true;
  // Numeric forms such as 2130706433, 0x7f000001 or 0177.0.0.1 are rejected outright.
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) return true;
  if (/^[0-9.x]+$/i.test(host) && /\d/.test(host)) return true;
  return false;
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

export function checkPublicHttpsUrl(raw: unknown, maxLength = 2048): UrlCheck {
  if (typeof raw !== "string") return { ok: false, reason: "url must be a string" };
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed.length > maxLength) return { ok: false, reason: "url length is invalid" };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F\s]/.test(trimmed)) return { ok: false, reason: "url contains whitespace or control characters" };
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, reason: "url is not valid" };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "only https urls are allowed" };
  if (url.username !== "" || url.password !== "") return { ok: false, reason: "url must not contain credentials" };
  if (isPrivateHostname(url.hostname)) return { ok: false, reason: "url host is private, local or reserved" };
  if (!url.hostname.includes(".") && !url.hostname.includes(":")) return { ok: false, reason: "url host must be a public domain" };
  return { ok: true, url };
}
