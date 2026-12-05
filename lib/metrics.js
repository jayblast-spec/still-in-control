// @ts-check
// All the arithmetic of the study, with no network in it. The collector, the
// page and the tests run the same functions.

import { STUDY, HORIZONS } from "./config.js";

/** @typedef {{ mintAuthority: string|null, freezeAuthority: string|null }} Auth */

/**
 * "none" when both authorities are revoked, otherwise which ones are live:
 * "M" mint, "F" freeze, "MF" both.
 * @param {Auth} a
 */
export function authCode(a) {
  const c = `${a.mintAuthority ? "M" : ""}${a.freezeAuthority ? "F" : ""}`;
  return c || "none";
}

/** The two cohorts the study compares. @param {string} code */
export const cohortOf = (code) => (code === "none" ? "revoked" : "control");

export const COHORT_LABEL = /** @type {Record<string,string>} */ ({
  revoked: "Revoked",
  control: "Still in control",
});

export const CODE_LABEL = /** @type {Record<string,string>} */ ({
  none: "Both revoked",
  M: "Mint authority live",
  F: "Freeze authority live",
  MF: "Mint and freeze live",
});

/** @param {number[]} xs */
export function median(xs) { return quantile(xs, 0.5); }

/**
 * Linear-interpolated quantile. NaN for an empty list.
 * @param {number[]} xs @param {number} q
 */
export function quantile(xs, q) {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return NaN;
  const pos = (v.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return v[lo] + (v[hi] - v[lo]) * (pos - lo);
}

/**
 * Wilson score interval for a share, 95%.
 * @param {number} k successes @param {number} n trials
 */
export function wilson(k, n) {
  if (n === 0) return { p: NaN, lo: NaN, hi: NaN, k, n };
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { p, lo: Math.max(0, c - h), hi: Math.min(1, c + h), k, n };
}

/** True when two Wilson intervals share any ground.
 * @param {{lo:number,hi:number}} a @param {{lo:number,hi:number}} b */
export const overlaps = (a, b) => a.lo <= b.hi && b.lo <= a.hi;

/**
 * @typedef {object} StudyPool
 * @property {string} pool
 * @property {string} mint
 * @property {string} sym
 * @property {string} name
 * @property {string} dex
 * @property {number} created unix seconds
 * @property {string} ag authority code
 * @property {string|null} ma mint authority address
 * @property {string|null} fa freeze authority address
 * @property {string} prog
 * @property {string[]} ext
 * @property {number[]} vol hourly volume, USD, from the creation hour
 * @property {number[]} price hourly close, USD, carried forward
 * @property {number|null} res reserve at read time, USD
 * @property {number|null} v24 24h volume at read time, USD
 * @property {string|null} [cg] Coingecko coin id when the token is listed as a coin
 * @property {number|null} [holders] holder count at the read
 */

/** First 24 hours of trading volume. @param {{vol:number[]}} p */
export const firstDayVolume = (p) => p.vol.slice(0, 24).reduce((s, x) => s + x, 0);

/** Volume over the 24 hours ending at age `T` hours. @param {{vol:number[]}} p @param {number} T */
export function trailing24(p, T) {
  let s = 0;
  for (let i = Math.max(0, T - 24); i < Math.min(T, p.vol.length); i++) s += p.vol[i];
  return s;
}

/** A pool counts as a market only if it traded enough in its first day. @param {{vol:number[]}} p */
export const passesGate = (p) => firstDayVolume(p) >= STUDY.gateFirstDayVolumeUsd;

/** @param {{vol:number[]}} p @param {number} T */
export const aliveAt = (p, T) => trailing24(p, T) >= STUDY.aliveVolumeUsd;

/** Volume in the 24h ending at T as a share of the first day's volume. @param {{vol:number[]}} p @param {number} T */
export function retentionAt(p, T) {
  const f = firstDayVolume(p);
  return f > 0 ? trailing24(p, T) / f : NaN;
}

/**
 * Running fall from the highest hourly close so far. 0 at a new high, -0.9 is down 90%.
 * @param {number[]} price
 */
export function drawdownSeries(price) {
  let peak = 0;
  return price.map((x) => {
    if (!(x > 0)) return peak > 0 ? -1 : 0;
    if (x > peak) peak = x;
    return x / peak - 1;
  });
}

/** @param {{price:number[]}} p @param {number} T drawdown at age T hours */
export const drawdownAt = (p, T) => drawdownSeries(p.price)[Math.min(T, p.price.length) - 1] ?? NaN;

/**
 * @typedef {object} Summary
 * @property {number} n
 * @property {Record<number, ReturnType<typeof wilson>>} alive share still trading at each horizon
 * @property {Record<number, number>} retention median volume retention at each horizon
 * @property {Record<number, ReturnType<typeof wilson>>} collapsed share down 90% or more from peak
 * @property {number[]} ddMedian median drawdown at each hour
 * @property {number[]} ddLo first quartile of drawdown, each hour
 * @property {number[]} ddHi third quartile of drawdown, each hour
 * @property {number} firstDayMedian
 * @property {number} reserveMedian
 * @property {ReturnType<typeof wilson>} holdsLiquidity reserve now at or above $1k
 * @property {ReturnType<typeof wilson>} pulled reserve now below the pulled line
 */

/**
 * Cohort summary over pools that already passed the gate.
 * @param {StudyPool[]} pools
 * @returns {Summary}
 */
export function summarize(pools) {
  const n = pools.length;
  /** @type {Summary} */
  const s = { n, alive: {}, retention: {}, collapsed: {}, ddMedian: [], ddLo: [], ddHi: [], firstDayMedian: NaN, reserveMedian: NaN, holdsLiquidity: wilson(0, 0), pulled: wilson(0, 0) };
  for (const T of HORIZONS) {
    s.alive[T] = wilson(pools.filter((p) => aliveAt(p, T)).length, n);
    s.retention[T] = median(pools.map((p) => retentionAt(p, T)));
    s.collapsed[T] = wilson(pools.filter((p) => drawdownAt(p, T) <= STUDY.collapseDrawdown).length, n);
  }
  const series = pools.map((p) => drawdownSeries(p.price));
  for (let h = 0; h < STUDY.hours; h++) {
    const col = series.map((d) => d[h]);
    s.ddMedian.push(median(col)); s.ddLo.push(quantile(col, 0.25)); s.ddHi.push(quantile(col, 0.75));
  }
  s.firstDayMedian = median(pools.map(firstDayVolume));
  const res = pools.filter((p) => p.res !== null);
  s.reserveMedian = median(res.map((p) => /** @type {number} */ (p.res)));
  s.holdsLiquidity = wilson(res.filter((p) => /** @type {number} */ (p.res) >= 1000).length, res.length);
  s.pulled = wilson(res.filter((p) => /** @type {number} */ (p.res) < STUDY.pulledReserveUsd).length, res.length);
  return s;
}

/**
 * Splits gated pools into the two cohorts and summarizes each.
 * @param {StudyPool[]} pools
 */
export function cohorts(pools) {
  const gated = pools.filter(passesGate);
  const control = gated.filter((p) => cohortOf(p.ag) === "control");
  const revoked = gated.filter((p) => cohortOf(p.ag) === "revoked");
  return { gated, control, revoked, controlSummary: summarize(control), revokedSummary: summarize(revoked) };
}

/** Smallest cohort size at which the page will state a comparison. */
export const MIN_N = 20;

/**
 * Plain-language verdict on a share, from two intervals. Never claims more
 * than the data holds.
 * @param {ReturnType<typeof wilson>} a still in control
 * @param {ReturnType<typeof wilson>} b revoked
 */
export function verdict(a, b) {
  if (a.n < MIN_N || b.n < MIN_N) return "too-few";
  if (overlaps(a, b)) return "inconclusive";
  return a.p > b.p ? "control-higher" : "control-lower";
}

/**
 * @typedef {object} LivePool
 * @property {string} pool
 * @property {string} mint
 * @property {string} sym
 * @property {string} name
 * @property {string} dex
 * @property {number} created
 * @property {string} ag
 * @property {string|null} ma
 * @property {string|null} fa
 * @property {string} prog
 * @property {number} enrolled unix seconds
 * @property {number} res0 reserve when first seen, USD
 * @property {[number, number|null, number|null, number|null][]} obs [unix, reserve, volume24h, price]
 */

/**
 * Reserve at the first observation at or after `ageH` hours of pool age, no
 * more than `slackH` hours late. Null when the pool has not been seen then.
 * @param {LivePool} p @param {number} ageH @param {number} [slackH]
 */
export function liveAt(p, ageH, slackH = 12) {
  const lo = p.created + ageH * 3600;
  const o = p.obs.find((x) => x[0] >= lo && x[0] <= lo + slackH * 3600 && x[1] !== null);
  return o ? { t: o[0], reserve: /** @type {number} */ (o[1]), vol24: o[2], price: o[3] } : null;
}

/**
 * Live cohort summary: how many pools reached each age, and what share kept
 * at least half the reserve they were first seen with.
 * @param {LivePool[]} pools
 */
export function summarizeLive(pools) {
  const out = { n: pools.length, ages: /** @type {Record<number, {reached:number, kept:ReturnType<typeof wilson>, medianRatio:number}>} */ ({}) };
  for (const ageH of [24, 48, 168]) {
    const seen = pools.map((p) => ({ p, o: liveAt(p, ageH) })).filter((x) => x.o && x.p.res0 > 0);
    const ratios = seen.map((x) => /** @type {NonNullable<typeof x.o>} */ (x.o).reserve / x.p.res0);
    out.ages[ageH] = { reached: seen.length, kept: wilson(ratios.filter((r) => r >= 0.5).length, seen.length), medianRatio: median(ratios) };
  }
  return out;
}

/** Reserve ratio over pool age, bucketed by 6 hours, with how many pools sit in each bucket.
 * @param {LivePool[]} pools */
export function liveCurve(pools) {
  /** @type {Map<number, number[]>} */
  const buckets = new Map();
  for (const p of pools) {
    if (!(p.res0 > 0)) continue;
    for (const o of p.obs) {
      if (o[1] === null) continue;
      const age = (o[0] - p.created) / 3600;
      if (age < 0) continue;
      const b = Math.floor(age / 6) * 6;
      const arr = buckets.get(b) ?? [];
      arr.push(o[1] / p.res0);
      buckets.set(b, arr);
    }
  }
  return [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([age, r]) => ({ age, n: r.length, median: median(r) }));
}

/** Short address for display. @param {string} s */
export const short = (s) => (s.length > 12 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s);

/**
 * Share of pools still trading at every hour from 24 to 168, with Wilson bands.
 * "Still trading at hour T" means the 24 hours before T carried at least the
 * alive-volume line.
 * @param {StudyPool[]} pools
 */
export function aliveCurve(pools) {
  const n = pools.length;
  const pre = pools.map((p) => {
    const a = [0];
    for (const v of p.vol) a.push(a[a.length - 1] + v);
    return a;
  });
  const out = [];
  for (let T = 24; T <= STUDY.hours; T++) {
    let k = 0;
    for (const a of pre) if (a[T] - a[T - 24] >= STUDY.aliveVolumeUsd) k++;
    const w = wilson(k, n);
    out.push({ T, p: w.p, lo: w.lo, hi: w.hi });
  }
  return out;
}

/** Where each pool's reserve stands at read time, in four bands.
 * @param {StudyPool[]} pools */
export function liquidityBands(pools) {
  const res = pools.filter((p) => p.res !== null).map((p) => /** @type {number} */ (p.res));
  const n = res.length;
  const c = { pulled: 0, thin: 0, holds: 0, deep: 0 };
  for (const r of res) {
    if (r < STUDY.pulledReserveUsd) c.pulled++;
    else if (r < 1000) c.thin++;
    else if (r < 10000) c.holds++;
    else c.deep++;
  }
  return { n, ...c };
}

/**
 * Same-venue comparison: for each venue that has at least `minEach` gated pools
 * in both cohorts, the share still trading at 7 days.
 * @param {StudyPool[]} pools @param {number} [minEach]
 */
export function byVenue(pools, minEach = 5) {
  /** @type {Map<string, {control: StudyPool[], revoked: StudyPool[]}>} */
  const m = new Map();
  for (const p of pools) {
    const e = m.get(p.dex) ?? { control: [], revoked: [] };
    e[cohortOf(p.ag)].push(p);
    m.set(p.dex, e);
  }
  return [...m.entries()]
    .map(([dex, e]) => ({
      dex,
      control: wilson(e.control.filter((p) => aliveAt(p, STUDY.hours)).length, e.control.length),
      revoked: wilson(e.revoked.filter((p) => aliveAt(p, STUDY.hours)).length, e.revoked.length),
    }))
    .filter((r) => r.control.n >= minEach && r.revoked.n >= minEach)
    .sort((a, b) => b.control.n + b.revoked.n - (a.control.n + a.revoked.n));
}
