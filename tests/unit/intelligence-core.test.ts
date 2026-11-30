import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanText, normalizeText, stem, tokenize, MAX_NORMALIZED_LENGTH } from "../../src/lib/intelligence/normalize.ts";
import {
  BUSINESS_MODEL_TYPES, INDUSTRIES, OUTCOMES, SOURCE_TYPES, mapFundingStage, mapIndustries, mapIndustry, mapOutcome,
} from "../../src/lib/intelligence/taxonomy.ts";
import { classifyBusinessModel } from "../../src/lib/intelligence/business-model.ts";
import { readFileSync } from "node:fs";

test("normalize: unicode, html, control chars, whitespace", () => {
  assert.equal(cleanText("  Ｆｉｎｔｅｃｈ\u0000  APP\u200B  "), "fintech app");
  assert.equal(cleanText("<script>alert(1)</script>Hello <b>World</b>"), "hello world");
  assert.equal(cleanText("a\n\t b   c"), "a b c");
  assert.equal(cleanText(""), "");
  assert.equal(cleanText(null), "");
  assert.equal(cleanText(42), "");
  assert.equal(cleanText("x".repeat(MAX_NORMALIZED_LENGTH + 100)).length, MAX_NORMALIZED_LENGTH);
});

test("normalize: tokens drop stopwords and stem lightly", () => {
  assert.deepEqual(tokenize("The payments are processing for the startups"), ["payment", "process", "startup"]);
  assert.deepEqual(tokenize("   "), []);
  assert.deepEqual(tokenize("日本語 テキスト"), ["日本語", "テキスト"]);
  assert.equal(stem("companies"), "company");
  assert.equal(stem("class"), "class");
  const n = normalizeText("y".repeat(20), 10);
  assert.equal(n.truncated, true);
});

test("normalize: output is plain tokens, quotes and sql are inert text", () => {
  const t = tokenize("'; DROP TABLE startups; --");
  assert.ok(t.every((x) => /^[\p{L}\p{N}]+$/u.test(x)));
});

test("taxonomy outcome/source values match the Prisma enums", () => {
  const schema = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8");
  const enumValues = (name: string) => {
    const m = new RegExp(`enum ${name} \\{([^}]*)\\}`).exec(schema);
    assert.ok(m, name);
    return m[1].split("\n").map((l) => l.trim()).filter(Boolean);
  };
  assert.deepEqual([...OUTCOMES], enumValues("StartupOutcome"));
  assert.deepEqual([...SOURCE_TYPES], enumValues("SourceType"));
  assert.ok(INDUSTRIES.includes("UNKNOWN"));
  assert.equal(BUSINESS_MODEL_TYPES.length, 15); // 13 models + HYBRID + UNKNOWN
});

test("mapOutcome: Failed needs evidence, Acquired is not failure", () => {
  assert.equal(mapOutcome("Failed"), "UNKNOWN");
  assert.equal(mapOutcome("Failed", { hasEvidence: true }), "SHUT_DOWN");
  assert.equal(mapOutcome("Acquired"), "ACQUIRED");
  assert.equal(mapOutcome("Acquired", { hasEvidence: true }), "ACQUIRED");
  assert.equal(mapOutcome("Active"), "ACTIVE");
  assert.equal(mapOutcome("Successful"), "ACTIVE");
  assert.equal(mapOutcome(""), "UNKNOWN");
  assert.equal(mapOutcome(undefined), "UNKNOWN");
  assert.equal(mapOutcome("weird"), "UNKNOWN");
});

test("mapIndustry: compound labels, empty and unmatched", () => {
  assert.equal(mapIndustry("Fintech & Payments"), "FINTECH");
  assert.ok(mapIndustries("Automotive & E-commerce").includes("ECOMMERCE"));
  assert.ok(mapIndustries("Automotive & E-commerce").includes("TRANSPORTATION"));
  assert.equal(mapIndustry(""), "UNKNOWN");
  assert.equal(mapIndustry(null), "UNKNOWN");
  assert.equal(mapIndustry("Basket weaving"), "OTHER");
  assert.equal(mapFundingStage("Series A"), "SERIES_A");
  assert.equal(mapFundingStage("pre-seed"), "PRE_SEED");
  assert.equal(mapFundingStage("???"), "UNKNOWN");
});

test("business model: single, hybrid, unknown, weak", () => {
  const s = classifyBusinessModel("A SaaS dashboard with per-seat pricing");
  assert.equal(s.primary, "SAAS");
  assert.deepEqual(s.types, ["SAAS"]);
  assert.ok(s.matchedSignals.length >= 3);
  const h = classifyBusinessModel("A marketplace connecting buyers and sellers, funded by advertising and sponsorship");
  assert.equal(h.primary, "HYBRID");
  assert.ok(h.types.includes("MARKETPLACE") && h.types.includes("ADVERTISING"));
  const u = classifyBusinessModel("We help people be happier");
  assert.equal(u.primary, "UNKNOWN");
  assert.deepEqual(u.types, ["UNKNOWN"]);
  assert.equal(u.confidence, "none");
  assert.deepEqual(u.matchedSignals, []);
  const w = classifyBusinessModel("It has an api");
  assert.equal(w.confidence, "low");
  assert.equal(w.primary, "API_PLATFORM");
  assert.equal(classifyBusinessModel(undefined).primary, "UNKNOWN");
});
