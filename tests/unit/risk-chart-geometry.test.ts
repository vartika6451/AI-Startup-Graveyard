import { test } from "node:test";
import assert from "node:assert/strict";
import { bandCounts, barGeometry, polar, radarGeometry, scaleLinear, timelineGeometry, trendGeometry } from "../../src/lib/risk/chart-geometry.ts";

test("scaleLinear maps and handles a zero width domain", () => {
  assert.equal(scaleLinear(50, 0, 100, 0, 200), 100);
  assert.equal(scaleLinear(5, 5, 5, 0, 10), 5);
});

test("polar puts axis 0 straight up and axis 1 of 4 to the right", () => {
  assert.deepEqual(polar(100, 100, 50, 0, 4), { x: 100, y: 50 });
  assert.deepEqual(polar(100, 100, 50, 1, 4), { x: 150, y: 100 });
});

test("radar geometry places known axes by value and omits unknown ones", () => {
  const g = radarGeometry([100, 50, null, 0], 100, 100, 80);
  assert.equal(g.axes.length, 4);
  assert.deepEqual(g.axes[0].point, { x: 100, y: 20 });
  assert.equal(g.axes[2].known, false);
  assert.equal(g.axes[2].point, null);
  assert.deepEqual(g.axes[3].point, { x: 100, y: 100 });
  assert.equal(g.rings.length, 4);
  assert.notEqual(g.polygon, "");
});

test("radar polygon is empty with fewer than three known axes and with no data", () => {
  assert.equal(radarGeometry([10, null, null, 20], 50, 50, 40).polygon, "");
  assert.deepEqual(radarGeometry([], 50, 50, 40), { axes: [], rings: [], polygon: "" });
});

test("radar clamps out of range values", () => {
  const g = radarGeometry([500, -20, 50], 100, 100, 80);
  assert.deepEqual(g.axes[0].point, { x: 100, y: 20 });
  assert.deepEqual(g.axes[1].point?.x, polar(100, 100, 0, 1, 3).x);
});

test("trend scaling is ordered by time and higher scores sit higher", () => {
  const g = trendGeometry([{ time: 2000, score: 80 }, { time: 1000, score: 20 }], 300, 200, 20);
  assert.equal(g.points.length, 2);
  assert.equal(g.points[0].x, 20);
  assert.equal(g.points[1].x, 280);
  assert.ok(g.points[1].y < g.points[0].y);
  assert.ok(g.path.startsWith("M20 "));
  assert.equal(g.grid.length, 5);
});

test("trend with no data is empty and with one point is centred without a path", () => {
  const empty = trendGeometry([], 300, 200);
  assert.deepEqual(empty.points, []);
  assert.equal(empty.path, "");
  const one = trendGeometry([{ time: 5, score: 40 }], 300, 200);
  assert.equal(one.points.length, 1);
  assert.equal(one.points[0].x, 150);
  assert.equal(one.path, "");
});

test("bar geometry skips null, negative and non finite values and caps at max", () => {
  const bars = barGeometry([50, null, -1, Number.NaN, 200], 300, 200, 100, 20);
  assert.deepEqual(bars.map((b) => b.index), [0, 4]);
  assert.equal(bars[1].height, 160);
  assert.equal(bars[0].height, 80);
  assert.deepEqual(barGeometry([], 300, 200, 100), []);
  assert.deepEqual(barGeometry([1], 300, 200, 0), []);
});

test("bandCounts keeps fixed order and ignores unknown strings", () => {
  const c = bandCounts(["HIGH", "HIGH", "LOW", "bogus", null, undefined]);
  assert.deepEqual(c.map((x) => x.band), ["VERY_LOW", "LOW", "MODERATE", "HIGH", "CRITICAL"]);
  assert.deepEqual(c.map((x) => x.count), [0, 1, 0, 2, 0]);
});

test("timeline places by time, lanes by severity, skips bad times", () => {
  const m = timelineGeometry([{ time: 0, severity: "LOW" }, { time: 100, severity: "CRITICAL" }, { time: Number.NaN, severity: "HIGH" }], 300, 20);
  assert.equal(m.length, 2);
  assert.equal(m[0].x, 20);
  assert.equal(m[1].x, 280);
  assert.equal(m[1].lane, 3);
  assert.deepEqual(timelineGeometry([], 300), []);
  assert.equal(timelineGeometry([{ time: 7, severity: "HIGH" }], 300)[0].x, 150);
});
