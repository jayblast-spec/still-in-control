// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  authCode, cohortOf, wilson, overlaps, quantile, median, firstDayVolume, trailing24, passesGate, aliveAt, retentionAt,
  drawdownSeries, summarize, cohorts, aliveCurve, liquidityBands, byVenue, verdict, liveAt, summarizeLive, liveCurve,
} from "../lib/metrics.js";
import { findings } from "../lib/insight.js";
import { STUDY } from "../lib/config.js";

/** @param {Partial<import("../lib/metrics.js").StudyPool>} o */
function pool(o = {}) {
  return /** @type {import("../lib/metrics.js").StudyPool} */ ({
    pool: "P", mint: "M", sym: "T", name: "Tok", dex: "raydium", created: 0, ag: "none", ma: null, fa: null, prog: "Token", ext: [],
    vol: new Array(168).fill(0), price: new Array(168).fill(1), res: 5000, v24: 0, ...o,
  });
}
/** Volume `first` spread over day 1 and `later` per hour afterwards. */
const vols = (first = 6000, later = 0) => Array.from({ length: 168 }, (_, i) => (i < 24 ? first / 24 : later));

test("authority code names which keys are live", () => {
  assert.equal(authCode({ mintAuthority: null, freezeAuthority: null }), "none");
  assert.equal(authCode({ mintAuthority: "a", freezeAuthority: null }), "M");
  assert.equal(authCode({ mintAuthority: null, freezeAuthority: "b" }), "F");
  assert.equal(authCode({ mintAuthority: "a", freezeAuthority: "b" }), "MF");
  assert.equal(cohortOf("none"), "revoked");
  for (const c of ["M", "F", "MF"]) assert.equal(cohortOf(c), "control");
});

test("wilson interval matches a hand calculation and stays inside 0..1", () => {
  const w = wilson(3, 10);
  assert.ok(Math.abs(w.lo - 0.1078) < 0.001 && Math.abs(w.hi - 0.6032) < 0.001);
  assert.equal(wilson(0, 10).lo, 0);
  assert.equal(wilson(10, 10).hi, 1);
  assert.ok(Number.isNaN(wilson(0, 0).p));
});

test("overlap is symmetric", () => {
  assert.equal(overlaps({ lo: 0.1, hi: 0.3 }, { lo: 0.25, hi: 0.5 }), true);
  assert.equal(overlaps({ lo: 0.4, hi: 0.5 }, { lo: 0.1, hi: 0.3 }), false);
});

test("quantiles interpolate and ignore non-finite values", () => {
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(quantile([10, 20, 30, 40, 50], 0.25), 20);
  assert.equal(median([1, NaN, 3]), 2);
  assert.ok(Number.isNaN(median([])));
});

test("gate uses first-day volume only", () => {
  const big = pool({ vol: vols(STUDY.gateFirstDayVolumeUsd) });
  const small = pool({ vol: vols(STUDY.gateFirstDayVolumeUsd - 1) });
  const late = pool({ vol: vols(0, 10000) });
  assert.equal(passesGate(big), true);
  assert.equal(passesGate(small), false);
  assert.equal(passesGate(late), false);
  assert.ok(Math.abs(firstDayVolume(big) - STUDY.gateFirstDayVolumeUsd) < 1e-6);
});

test("trailing volume covers the 24 hours before T", () => {
  const p = pool({ vol: Array.from({ length: 168 }, (_, i) => i) });
  assert.equal(trailing24(p, 48), Array.from({ length: 24 }, (_, i) => 24 + i).reduce((a, b) => a + b, 0));
  assert.equal(trailing24(p, 10), 45);
});

test("alive and retention follow the volume line", () => {
  const dead = pool({ vol: vols(6000, 0) });
  const live = pool({ vol: vols(6000, 100) });
  assert.equal(aliveAt(dead, 48), false);
  assert.equal(aliveAt(live, 48), true);
  assert.equal(retentionAt(dead, 168), 0);
  assert.ok(Math.abs(retentionAt(live, 168) - 2400 / 6000) < 1e-9);
});

test("drawdown is the fall from the running peak", () => {
  assert.deepEqual(drawdownSeries([1, 2, 4, 2, 1, 8]), [0, 0, 0, -0.5, -0.75, 0]);
  const d = drawdownSeries([0, 5, 0.5]);
  assert.equal(d[0], 0);
  assert.ok(Math.abs(d[2] + 0.9) < 1e-9);
});

test("cohorts split on authority and only count gated pools", () => {
  const g = (/** @type {string} */ ag, /** @type {number} */ later = 0) => pool({ ag, vol: vols(6000, later) });
  const pools = [g("M", 100), g("MF", 0), g("none", 100), g("none", 100), g("none", 0), pool({ ag: "F" })];
  const c = cohorts(pools);
  assert.equal(c.control.length, 2);
  assert.equal(c.revoked.length, 3);
  assert.equal(c.gated.length, 5);
  assert.equal(c.controlSummary.alive[168].k, 1);
  assert.equal(c.revokedSummary.alive[168].k, 2);
  assert.equal(c.revokedSummary.alive[24].p, 1);
});

test("summary reports drawdown bands over every hour", () => {
  const s = summarize([pool({ vol: vols(), price: [1, ...new Array(167).fill(0.05)] })]);
  assert.equal(s.ddMedian.length, STUDY.hours);
  assert.equal(s.collapsed[48].k, 1);
  assert.equal(s.pulled.k, 0);
});

test("alive curve starts at the gate and cannot rise above 1", () => {
  const curve = aliveCurve([pool({ vol: vols(6000, 100) }), pool({ vol: vols(6000, 0) })]);
  assert.equal(curve[0].T, 24);
  assert.equal(curve[0].p, 1);
  assert.equal(curve.at(-1)?.T, STUDY.hours);
  assert.equal(curve.at(-1)?.p, 0.5);
  assert.ok(curve.every((c) => c.hi <= 1 && c.lo >= 0));
});

test("liquidity bands put each reserve in exactly one band", () => {
  const b = liquidityBands([50, 500, 5000, 50000, 99].map((res) => pool({ res })));
  assert.deepEqual([b.pulled, b.thin, b.holds, b.deep, b.n], [2, 1, 1, 1, 5]);
});

test("venue table keeps venues with enough pools on both sides", () => {
  const mk = (/** @type {string} */ dex, /** @type {string} */ ag, n = 1) => Array.from({ length: n }, () => pool({ dex, ag, vol: vols(6000, 100) }));
  const rows = byVenue([...mk("orca", "M", 5), ...mk("orca", "none", 6), ...mk("raydium", "M", 2), ...mk("raydium", "none", 9)], 5);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].dex, "orca");
  assert.equal(rows[0].control.p, 1);
});

test("verdict never overreaches", () => {
  assert.equal(verdict(wilson(5, 10), wilson(40, 100)), "too-few");
  assert.equal(verdict(wilson(10, 30), wilson(120, 300)), "inconclusive");
  assert.equal(verdict(wilson(2, 40), wilson(200, 400)), "control-lower");
  assert.equal(verdict(wilson(38, 40), wilson(100, 400)), "control-higher");
});

test("headline wording follows the verdict and quotes the real numbers", () => {
  const ctl = summarize(Array.from({ length: 5 }, () => pool({ vol: vols(6000, 100) })));
  const rev = summarize(Array.from({ length: 30 }, () => pool({ vol: vols(6000, 100) })));
  assert.equal(findings(ctl, rev).verdict, "too-few");
  assert.match(findings(ctl, rev).title, /5 pools/);
  const big = summarize(Array.from({ length: 40 }, () => pool({ vol: vols(6000, 100) })));
  const f = findings(big, rev);
  assert.equal(f.verdict, "inconclusive");
  assert.match(f.title, /100%/);
  assert.doesNotMatch(f.title + f.sub, /—/);
});

test("live observations find the reserve at an age and summarize it", () => {
  const h = 3600;
  const mk = (/** @type {number} */ res48) => /** @type {import("../lib/metrics.js").LivePool} */ ({
    pool: "L", mint: "M", sym: "L", name: "L", dex: "orca", created: 0, ag: "M", ma: "a", fa: null, prog: "Token", enrolled: h, res0: 1000,
    obs: [[h, 1000, 10, 1], [25 * h, 900, 10, 1], [49 * h, res48, 10, 1]],
  });
  assert.equal(liveAt(mk(100), 48)?.reserve, 100);
  assert.equal(liveAt(mk(100), 168), null);
  const s = summarizeLive([mk(100), mk(800)]);
  assert.equal(s.ages[48].reached, 2);
  assert.equal(s.ages[48].kept.k, 1);
  assert.equal(s.ages[168].reached, 0);
  const curve = liveCurve([mk(100)]);
  assert.deepEqual(curve.map((c) => c.age), [0, 24, 48]);
});
