// @ts-check
// Turns the cohort numbers into the sentences at the top of the page. Every
// number in the text is read from the data. The wording follows the verdict, so
// the page never says more than the intervals allow.

import { verdict, MIN_N } from "./metrics.js";
import { STUDY } from "./config.js";

/** @param {number} p */
const pc = (p) => `${Math.round(p * 100)}%`;

/**
 * @param {import("./metrics.js").Summary} control
 * @param {import("./metrics.js").Summary} revoked
 */
export function findings(control, revoked) {
  const T = STUDY.hours;
  const a = control.alive[T];
  const b = revoked.alive[T];
  const v = verdict(a, b);
  const nC = control.n;
  const nR = revoked.n;
  /** @type {string} */
  let title;
  if (v === "too-few") {
    title = `So far ${nC} pool${nC === 1 ? "" : "s"} with a live authority cleared the bar, too few to call. ${nR} revoked pools set the baseline.`;
  } else if (v === "inconclusive") {
    title = `A week in, ${pc(a.p)} of pools with a live authority were still trading, against ${pc(b.p)} of revoked ones. With this many pools, that is not a difference.`;
  } else if (v === "control-higher") {
    title = `A week in, ${pc(a.p)} of pools with a live authority were still trading, against ${pc(b.p)} of revoked ones. Keeping the keys did not hurt survival here.`;
  } else {
    title = `A week in, only ${pc(a.p)} of pools with a live authority were still trading, against ${pc(b.p)} of revoked ones.`;
  }
  const c = control.collapsed[T];
  const r = revoked.collapsed[T];
  const sub = v === "too-few"
    ? `The comparison needs at least ${MIN_N} gated pools on each side before the page states a result.`
    : `Down 90% or more from the peak by day 7: ${pc(c.p)} of the ${nC} still-in-control pools and ${pc(r.p)} of the ${nR} revoked ones. The two groups favor different venues, so read the same-venue check before drawing a line.`;
  return { verdict: v, title, sub };
}
