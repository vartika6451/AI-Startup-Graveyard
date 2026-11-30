import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const dirs = ["src/app/dashboard/risk", "src/components/risk"];

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
}
const all = dirs.flatMap(files).filter((f) => /\.tsx?$/.test(f));
const read = (f: string) => readFileSync(f, "utf8");

test("risk dashboard files exist", () => {
  for (const f of ["page.tsx", "RiskClient.tsx", "api.ts", "error.tsx", "loading.tsx"]) assert.ok(existsSync(`src/app/dashboard/risk/${f}`), f);
  assert.ok(existsSync("src/components/risk/Charts.tsx"));
  assert.ok(all.length >= 10);
});

test("risk UI never uses dangerouslySetInnerHTML, innerHTML, eval or a chart library", () => {
  for (const f of all) {
    const t = read(f);
    assert.doesNotMatch(t, /dangerouslySetInnerHTML|\.innerHTML|\beval\(|new Function\(/, f);
    assert.doesNotMatch(t, /from\s+["'](recharts|chart\.js|react-chartjs-2|d3[^"']*|victory[^"']*|@nivo\/[^"']*)["']/, f);
  }
  assert.doesNotMatch(read("src/lib/risk/chart-geometry.ts"), /recharts|chart\.js/);
});

test("charts do not embed literal data arrays of scores", () => {
  const charts = read("src/components/risk/Charts.tsx");
  // A numeric array literal with 3 or more numbers would be demo data feeding a chart.
  assert.doesNotMatch(charts, /(?:=|\()\s*\[\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?\s*,\s*\d+/);
  assert.doesNotMatch(charts, /Math\.random|faker|demoData|mockData|sampleData/i);
  for (const name of ["RadarChart", "DistributionChart", "TrendChart", "CategoryComparisonChart", "SignalTimelineChart", "ScenarioComparisonChart"]) {
    assert.match(charts, new RegExp(`export function ${name}\\(\\{`), name);
  }
});

test("every chart has a title, a description and a table fallback", () => {
  const charts = read("src/components/risk/Charts.tsx");
  assert.match(charts, /role="img"/);
  assert.match(charts, /aria-labelledby/);
  assert.match(charts, /Show data table/);
  assert.equal((charts.match(/<Frame/g) ?? []).length, 6);
});

test("the dashboard page checks the session and the client does not compute scores", () => {
  const page = read("src/app/dashboard/risk/page.tsx");
  assert.ok(page.includes("getCurrentUser()"));
  assert.ok(!page.includes("prisma"));
  const client = read("src/app/dashboard/risk/RiskClient.tsx");
  assert.doesNotMatch(client, /scoreInput|simulateScenario|from "@\/lib\/risk\/(scoring|scenarios|signals|input)"/);
});

test("the client does not import node only modules", () => {
  for (const f of all) assert.doesNotMatch(read(f), /from ["']node:|from ["']@\/lib\/(prisma|risk-server|intelligence-server)/, f);
});

test("scenario UI is labelled hypothetical and AI text is labelled", () => {
  assert.match(read("src/components/risk/ScenarioPanel.tsx"), /Hypothetical/);
  assert.match(read("src/components/risk/Badges.tsx"), /HYPOTHETICAL/);
  assert.match(read("src/components/risk/Badges.tsx"), /MEASURED/);
  assert.match(read("src/components/risk/ExplainPanel.tsx"), /not by AI|AI\/TEMPLATE TEXT/);
});

test("risk UI files contain no em dashes", () => {
  for (const f of [...all, "src/lib/risk/chart-geometry.ts"]) assert.ok(!read(f).includes("\u2014"), f);
});

test("dashboard layout links to the risk page", () => {
  assert.match(read("src/app/dashboard/layout.tsx"), /href: "\/dashboard\/risk"/);
});
