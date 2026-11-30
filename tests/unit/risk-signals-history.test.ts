import { test } from "node:test";
import assert from "node:assert/strict";
import { ServiceError } from "../../src/lib/intelligence/services/errors.ts";
import { scoreInput } from "../../src/lib/risk/scoring.ts";
import {
  SIGNAL_STATUSES, SIGNAL_TRANSITIONS, assertTransition, buildManualSignal, canTransition, dedupeSignals, detectSignals, ideaKey, severityFor,
} from "../../src/lib/risk/signals.ts";
import type { SignalStatus } from "../../src/lib/risk/signals.ts";
import { analyzeHistory, toSimilarityInput } from "../../src/lib/risk/history.ts";
import type { HistoricalMatch, RiskHistoryProvider } from "../../src/lib/risk/history.ts";
import { fullInput } from "./risk-helpers.ts";

const isInvalid = (e: unknown) => e instanceof ServiceError && e.code === "INVALID";

test("severity thresholds", () => {
  assert.equal(severityFor(40), "LOW");
  assert.equal(severityFor(41), "MEDIUM");
  assert.equal(severityFor(61), "HIGH");
  assert.equal(severityFor(81), "CRITICAL");
});

test("signals: detected from indicators with evidence, unknowns get INSUFFICIENT_DATA, no BASE signal", () => {
  const key = ideaKey("a", "b");
  const sigs = detectSignals(scoreInput(fullInput()), key);
  assert.ok(sigs.length > 0);
  assert.ok(sigs.every((s) => s.status === "NEW" && s.evidence.length > 0 && s.dedupeKey.startsWith(`${key}|`)));
  assert.ok(!sigs.some((s) => s.code === "BASE"));
  const comp = sigs.find((s) => s.code === "COMPETITOR_COUNT")!;
  assert.equal(comp.severity, "CRITICAL"); // competition dimension score 100 (clamped)
  const empty = detectSignals(scoreInput({ ideaName: "x", ideaText: "y" }), key);
  assert.equal(empty.length, 8);
  assert.ok(empty.every((s) => s.code === "INSUFFICIENT_DATA" && s.severity === "MEDIUM"));
});

test("signals: dedupe against open keys and within a list", () => {
  const sigs = detectSignals(scoreInput(fullInput()), "k");
  const doubled = [...sigs, ...sigs];
  assert.equal(dedupeSignals(doubled, new Set()).length, sigs.length);
  assert.equal(dedupeSignals(sigs, new Set(sigs.map((s) => s.dedupeKey))).length, 0);
  assert.equal(ideaKey("A  b", "C"), ideaKey("a b", "c"));
  assert.notEqual(ideaKey("a", "c"), ideaKey("b", "c"));
});

test("signal transitions: allowed paths and every illegal pair rejected", () => {
  assert.ok(canTransition("NEW", "ACKNOWLEDGED"));
  assert.ok(canTransition("ACKNOWLEDGED", "INVESTIGATING"));
  assert.ok(canTransition("INVESTIGATING", "RESOLVED"));
  assert.ok(canTransition("INVESTIGATING", "DISMISSED"));
  assert.throws(() => assertTransition("NEW", "RESOLVED"), isInvalid);
  assert.throws(() => assertTransition("RESOLVED", "NEW"), isInvalid);
  assert.throws(() => assertTransition("DISMISSED", "INVESTIGATING"), isInvalid);
  assert.throws(() => assertTransition("NEW", "NEW"), isInvalid);
  assert.throws(() => assertTransition("NEW", "BOGUS" as SignalStatus), isInvalid);
  for (const from of SIGNAL_STATUSES) {
    for (const to of SIGNAL_STATUSES) assert.equal(canTransition(from, to), SIGNAL_TRANSITIONS[from].includes(to));
  }
  assert.deepEqual(SIGNAL_TRANSITIONS.RESOLVED, []);
});

test("manual signal: source URL validated, bad inputs rejected", () => {
  const ok = buildManualSignal({ ideaKey: "k", dimension: "COMPETITION", code: "BIG_ENTRANT", severity: "HIGH", title: "Big entrant", evidence: [{ note: "press", sourceUrl: "https://example.com/a" }] });
  assert.equal(ok.evidence[0].sourceUrl, "https://example.com/a");
  assert.equal(ok.status, "NEW");
  const mk = (sourceUrl: string) => () => buildManualSignal({ ideaKey: "k", dimension: "COMPETITION", code: "X", severity: "LOW", title: "t", evidence: [{ note: "n", sourceUrl }] });
  for (const u of ["http://example.com", "https://localhost/x", "https://127.0.0.1/x", "https://169.254.169.254/", "javascript:alert(1)", "https://u:p@example.com/"]) {
    assert.throws(mk(u), isInvalid, u);
  }
  assert.throws(() => buildManualSignal({ ideaKey: "k", dimension: "NOPE" as never, code: "X", severity: "LOW", title: "t" }), isInvalid);
  assert.throws(() => buildManualSignal({ ideaKey: "k", dimension: "MARKET", code: "bad code", severity: "LOW", title: "t" }), isInvalid);
  assert.throws(() => buildManualSignal({ ideaKey: "k", dimension: "MARKET", code: "X", severity: "SEVERE" as never, title: "t" }), isInvalid);
});

function provider(matches: HistoricalMatch[] | Error): RiskHistoryProvider {
  return {
    async findSimilar() {
      if (matches instanceof Error) throw matches;
      return matches;
    },
  };
}
const m = (over: Partial<HistoricalMatch> & { startupId: string; name: string }): HistoricalMatch => ({
  similarity: 0.7, outcome: "SHUT_DOWN", outcomeSourceIds: ["src-" + over.startupId], ...over,
});
const idea = { name: "i", text: "t", traits: { industry: "Fintech", businessModel: "B2C" } };

test("history: empty history is unknown and yields no similarity input", async () => {
  const a = await analyzeHistory(provider([]), idea);
  assert.equal(a.empty, true);
  assert.equal(a.comparableCount, 0);
  assert.equal(toSimilarityInput(a), undefined);
  assert.ok(a.limitations.some((l) => /unknown, not safe/.test(l)));
});

test("history: provider failure degrades to unknown without throwing", async () => {
  const a = await analyzeHistory(provider(new Error("boom")), idea);
  assert.equal(a.empty, true);
  assert.ok(a.limitations.some((l) => /lookup failed/.test(l)));
});

test("history: patterns need stored evidence, shared sourced reasons form a pattern", async () => {
  const a = await analyzeHistory(
    provider([
      m({ startupId: "s1", name: "One", similarity: 0.9, industry: "Media", failureReasons: [{ text: "Ran out of cash", sourceId: "r1" }] }),
      m({ startupId: "s2", name: "Two", similarity: 0.6, businessModel: "B2B", failureReasons: [{ text: "ran out of cash", sourceId: "r2" }, { text: "Bad team", sourceId: null }] }),
      m({ startupId: "s3", name: "Three", outcome: "ACTIVE", outcomeSourceIds: [] }),
    ]),
    idea,
  );
  assert.equal(a.comparableCount, 3);
  assert.equal(a.failedCount, 2);
  assert.equal(a.topFailedSimilarity, 0.9);
  const reason = a.patterns.filter((p) => p.kind === "SHUT_DOWN_REASON");
  assert.equal(reason.length, 1);
  assert.deepEqual(reason[0].startupIds.sort(), ["s1", "s2"]);
  assert.ok(reason[0].evidence.every((e) => e.sourceId));
  assert.ok(!a.patterns.some((p) => /Bad team/.test(p.summary)), "unsourced reason not used");
  assert.ok(a.limitations.some((l) => /no source/.test(l)));
  assert.equal(a.differences.length, 2);
  const cases = a.patterns.filter((p) => p.kind === "SHUT_DOWN_CASE");
  assert.ok(cases.every((c) => c.evidence.length > 0));
  assert.ok(a.patterns.every((p) => !/will fail|going to fail|doomed/i.test(p.summary)));
  const sim = toSimilarityInput(a)!;
  assert.equal(sim.comparableCount.source, "HISTORICAL");
  assert.equal(sim.failedCount.value, 2);
});

test("history: conflicting, unsourced and unknown outcomes are excluded from counts", async () => {
  const a = await analyzeHistory(
    provider([
      m({ startupId: "c1", name: "Conflict", conflictingOutcome: true }),
      m({ startupId: "c2", name: "Unsourced", outcomeSourceIds: [] }),
      m({ startupId: "c3", name: "Unk", outcome: "UNKNOWN", outcomeSourceIds: [] }),
      m({ startupId: "c4", name: "Real" }),
    ]),
    idea,
  );
  assert.equal(a.comparableCount, 1);
  assert.equal(a.failedCount, 1);
  assert.equal(a.conflicts.length, 1);
  assert.ok(a.limitations.some((l) => /Fewer than 3/.test(l)));
});

test("history: partial data, only unknown outcomes, is empty", async () => {
  const a = await analyzeHistory(provider([m({ startupId: "u", name: "U", outcome: "UNKNOWN", outcomeSourceIds: [] })]), idea);
  assert.equal(a.comparableCount, 0);
  assert.equal(a.empty, true);
  assert.equal(toSimilarityInput(a), undefined);
});

test("history: acquisitions count as comparable, not failed", async () => {
  const a = await analyzeHistory(provider([m({ startupId: "a1", name: "Acq", outcome: "ACQUIRED" })]), idea);
  assert.equal(a.comparableCount, 1);
  assert.equal(a.failedCount, 0);
  assert.equal(a.topFailedSimilarity, null);
  assert.equal(toSimilarityInput(a)!.topFailedSimilarity, undefined);
});
