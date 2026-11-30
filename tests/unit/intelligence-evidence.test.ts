import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyCompetitor, findCompetitors } from "../../src/lib/intelligence/competitors.ts";
import { buildTimeline, classifyOutcome } from "../../src/lib/intelligence/outcome.ts";
import {
  canonicalizeUrl, completenessScore, findDuplicateSources, groupClaims, validateSourceInput,
} from "../../src/lib/intelligence/evidence.ts";
import { checkPublicHttpsUrl } from "../../src/lib/intelligence/url-safety.ts";

const subject = {
  id: "s", problem: "freelancers struggle with late invoice payments", solution: "automated invoice reminders",
  customerSegment: "freelancers", industry: "Fintech",
};

test("competitors: direct, historical, emerging, indirect, substitute, adjacent", () => {
  const direct = classifyCompetitor(subject, { id: "d", problem: "freelancers late invoice payments", solution: "invoice reminders automated", customerSegment: "freelancers", outcome: "ACTIVE" });
  assert.equal(direct?.type, "DIRECT");
  assert.equal(direct?.basis, "INFERRED");
  assert.ok(direct && direct.reason.length > 10);

  const hist = classifyCompetitor(subject, { id: "h", problem: "freelancers late invoice payments", solution: "invoice reminders automated", outcome: "SHUT_DOWN" });
  assert.equal(hist?.type, "HISTORICAL");

  const emerging = classifyCompetitor(subject, { id: "e", problem: "freelancers late invoice payments", solution: "invoice reminders automated", outcome: "ACTIVE", foundedYear: 2025 }, { referenceYear: 2026 });
  assert.equal(emerging?.type, "EMERGING");

  const indirect = classifyCompetitor(subject, { id: "i", problem: "late invoice payments freelancers", solution: "factoring loans" });
  assert.equal(indirect?.type, "INDIRECT");

  const substitute = classifyCompetitor(subject, { id: "u", problem: "team chat", solution: "automated invoice reminders", customerSegment: "freelancers" });
  assert.equal(substitute?.type, "SUBSTITUTE");

  const adjacent = classifyCompetitor(subject, { id: "a", problem: "tax filing", solution: "tax software", customerSegment: "freelancers", industry: "Fintech & Payments" });
  assert.equal(adjacent?.type, "ADJACENT");
});

test("competitors: same industry alone yields no relationship; self excluded; known link is FACT", () => {
  assert.equal(classifyCompetitor(subject, { id: "x", problem: "crypto trading", solution: "exchange", customerSegment: "traders", industry: "Fintech" }), null);
  assert.equal(classifyCompetitor(subject, { id: "s", problem: subject.problem, solution: subject.solution }), null);
  const known = classifyCompetitor({ ...subject, knownCompetitorIds: ["k"] }, { id: "k", problem: "unrelated", solution: "other" });
  assert.equal(known?.basis, "FACT");
  assert.equal(known?.type, "DIRECT");
  const list = findCompetitors(subject, [{ id: "x", problem: "crypto", industry: "Fintech" }, { id: "d", problem: subject.problem, solution: subject.solution, customerSegment: "freelancers" }]);
  assert.deepEqual(list.map((c) => c.id), ["d"]);
});

test("outcome: acquired is not failed, inactive site is unknown, product vs company", () => {
  const acq = classifyOutcome({ events: [{ type: "ACQUISITION", date: "2020-05-01", sourceId: "src1" }] });
  assert.equal(acq.outcome, "ACQUIRED");
  assert.deepEqual(acq.sourceIds, ["src1"]);
  assert.equal(acq.unsourced, false);

  assert.equal(classifyOutcome({ websiteInactive: true }).outcome, "UNKNOWN");
  assert.match(classifyOutcome({ websiteInactive: true }).reason, /not evidence/);

  const prod = classifyOutcome({ events: [{ type: "SHUTDOWN", date: "2019", outcomeScope: "PRODUCT", sourceId: "p" }] });
  assert.equal(prod.outcome, "UNKNOWN");
  assert.equal(prod.scope, "PRODUCT");

  const co = classifyOutcome({ events: [{ type: "SHUTDOWN", date: "2019-01-01", outcomeScope: "COMPANY" }] });
  assert.equal(co.outcome, "SHUT_DOWN");
  assert.equal(co.unsourced, true);

  assert.equal(classifyOutcome({ storedOutcome: "ACTIVE" }).basis, "STORED");
  assert.equal(classifyOutcome({ events: [{ type: "PIVOT", date: "2018" }] }).outcome, "PIVOTED");
  assert.equal(classifyOutcome({}).outcome, "UNKNOWN");
});

test("outcome timeline keeps source id and date per event and never invents dates", () => {
  const t = buildTimeline([
    { type: "SHUTDOWN", date: "2020-03-01", sourceId: "b" },
    { type: "OTHER" },
    { type: "FOUNDED", date: "2015-01-01T00:00:00Z", sourceId: "a", datePrecision: "YEAR" },
    { type: "OTHER", date: "garbage" },
  ]);
  assert.deepEqual(t.map((e) => e.type), ["FOUNDED", "SHUTDOWN", "OTHER", "OTHER"]);
  assert.equal(t[0].sourceId, "a");
  assert.equal(t[0].date, "2015-01-01T00:00:00.000Z");
  assert.equal(t[2].date, null);
  assert.equal(t[3].date, null);
  assert.deepEqual(buildTimeline(undefined), []);
});

test("evidence: URL validation rejects unsafe urls", () => {
  for (const url of [
    "javascript:alert(1)", "http://example.com/a", "https://user:pass@example.com/a", "https://localhost/a",
    "https://127.0.0.1/a", "https://10.1.2.3/a", "https://192.168.0.1/a", "https://172.16.0.1/a", "https://169.254.169.254/a",
    "https://[::1]/a", "https://[fd00::1]/a", "https://[::ffff:127.0.0.1]/a", "https://2130706433/a", "https://0x7f000001/a",
    "https://service.internal/a", "https://printer.local/a", "file:///etc/passwd", "data:text/html,x", "https://exa mple.com", "",
    `https://example.com/${"a".repeat(3000)}`, "https://intranet/a",
  ]) {
    assert.equal(validateSourceInput({ url }).ok, false, url);
  }
  assert.equal(checkPublicHttpsUrl(42).ok, false);
  assert.equal(validateSourceInput({ url: "https://example.com/a" }).ok, true);
});

test("evidence: field validation and sanitising", () => {
  const bad = validateSourceInput({ url: "https://example.com/a", sourceType: "BLOG", publishedAt: "nope", confidence: 2, claimKey: "x y", title: 5 });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.issues.length, 5);
  const long = validateSourceInput({ url: "https://example.com/a", title: "t".repeat(501) });
  assert.equal(long.ok, false);
  const ok = validateSourceInput({
    url: "https://www.Example.com/a/?utm_source=x&b=2&a=1#frag", title: "<b>Shut</b>\u0000 down", publisher: "News", sourceType: "NEWS",
    publishedAt: "2020-01-02", claimKey: "outcome:SHUT_DOWN", confidence: 0.5,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.title, "Shut down");
    assert.equal(ok.value.canonicalUrl, "https://example.com/a?a=1&b=2");
    assert.equal(ok.value.publishedAt, "2020-01-02T00:00:00.000Z");
    assert.equal(ok.value.sourceType, "NEWS");
  }
  const dflt = validateSourceInput({ url: "https://example.com/a" });
  assert.ok(dflt.ok && dflt.value.sourceType === "OTHER" && dflt.value.title === null);
});

test("evidence: canonical URL and duplicate detection", () => {
  const c = (u: string) => canonicalizeUrl(new URL(u));
  assert.equal(c("https://WWW.example.com:443/a/"), "https://example.com/a");
  assert.equal(c("https://example.com/a?fbclid=1&z=1&y=2"), "https://example.com/a?y=2&z=1");
  const dups = findDuplicateSources([
    { canonicalUrl: "https://example.com/a", title: "T", publisher: "P" },
    { canonicalUrl: "https://example.com/a", title: "Other", publisher: "Q" },
    { canonicalUrl: "https://other.com/x", title: " t ", publisher: "p" },
    { canonicalUrl: "https://unique.com/y", title: "Z", publisher: "P" },
  ]);
  assert.deepEqual(dups, [[0, 1, 2]]);
  assert.deepEqual(findDuplicateSources([]), []);
});

test("evidence: conflicting claims are grouped and all retained", () => {
  const groups = groupClaims([
    { claimKey: "outcome", value: "SHUT_DOWN", sourceId: "a" },
    { claimKey: "outcome", value: "ACQUIRED", sourceId: "b" },
    { claimKey: "funding", value: "10", sourceId: "c" },
    { claimKey: "funding", value: "10", sourceId: "d" },
  ]);
  const outcome = groups.find((g) => g.claimKey === "outcome");
  assert.equal(outcome?.conflicting, true);
  assert.equal(outcome?.claims.length, 2);
  const funding = groups.find((g) => g.claimKey === "funding");
  assert.equal(funding?.conflicting, false);
  assert.equal(funding?.claims.length, 2);
});

test("completeness score formula", () => {
  assert.equal(completenessScore({}).score, 0);
  const full = completenessScore({
    description: "d", industry: "i", businessModelType: "SAAS", revenueModel: "r", targetAudience: "t", country: "US",
    fundingStage: "SEED", fundingRaised: 0, foundedYear: 2020, outcome: "ACTIVE", website: "https://example.com", sourceCount: 1,
  });
  assert.equal(full.score, 1);
  assert.deepEqual(full.missing, []);
  const part = completenessScore({ description: "d", outcome: "UNKNOWN", businessModelType: "UNKNOWN", fundingStage: "UNKNOWN", description2: "x" } as never);
  assert.equal(part.score, 0.083);
  assert.ok(part.missing.includes("outcome"));
  assert.equal(completenessScore({ fundingRaised: Number.NaN }).score, 0);
  assert.equal(completenessScore({ description: "  " }).score, 0);
});
