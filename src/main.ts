import "./style.css";
import {
  cohorts, aliveCurve, liquidityBands, byVenue, drawdownSeries, firstDayVolume, aliveAt, cohortOf, CODE_LABEL,
  summarize, summarizeLive, liveCurve, retentionAt, median, wilson, verdict, MIN_N, short as shortAddr,
} from "../lib/metrics.js";
import { findings } from "../lib/insight.js";
import { STUDY } from "../lib/config.js";
import { lineChart, attachHover, spark, tokenChart, type Series, type LineOpts } from "./charts";
import { usd, pct, price, etTime, etDate, esc, num, ageText } from "./format";

/* eslint-disable @typescript-eslint/no-explicit-any */
type P = any;
const CTL = "#dc4328";
const REV = "#17525f";
const app = document.getElementById("app")!;
const dexName = (id: string) => id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).replace("Damm V2", "DAMM v2").replace("Dlmm", "DLMM").replace("Clmm", "CLMM");
const CGLINK = `<a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">CoinGecko API</a>`;

const state: { study: any; live: any; all: P[]; scope: "fresh" | "all"; pools: P[]; filter: "all" | "control" | "revoked"; q: string; sort: string; dir: 1 | -1; shown: number; rows: Map<string, any> } = {
  study: null, live: null, all: [], scope: "fresh", pools: [], filter: "all", q: "", sort: "first", dir: -1, shown: 40, rows: new Map(),
};

async function load() {
  const [study, live] = await Promise.all([
    fetch("/data/study.json").then((r) => r.json()),
    fetch("/data/live.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  state.study = study;
  state.live = live && live.pools ? live : null;
  state.all = study.pools;
  state.pools = scoped();
  for (const p of state.all) {
    const dd = drawdownSeries(p.price);
    state.rows.set(p.pool, { first: firstDayVolume(p), alive7: aliveAt(p, STUDY.hours), alive2: aliveAt(p, 48), dd7: dd[STUDY.hours - 1], ret7: retentionAt(p, STUDY.hours), res: p.res ?? -1, age: p.created, cohort: cohortOf(p.ag) });
  }
  render();
}

/* ---------- helpers */
/** New launches only, or everything that passed the gate. */
const scoped = (): P[] => (state.scope === "fresh" ? state.all.filter((p: P) => !p.cg) : state.all);
function setScope(sc: "fresh" | "all") {
  if (sc === state.scope) return;
  state.scope = sc; state.pools = scoped(); state.shown = 40;
  const y = window.scrollY; render(); window.scrollTo(0, y);
}
const vsPair = (a: string, b: string) => `<span class="ctl">${a}</span> <span class="muted">vs</span> <span class="rev">${b}</span>`;
const ci = (w: any) => (w.n ? `${pct(w.lo)} to ${pct(w.hi)}` : "n/a");

function render() {
  const s = state.study;
  const c = cohorts(state.pools);
  const f = findings(c.controlSummary, c.revokedSummary);
  const m = s.meta;
  const live = state.live;
  const liveRuns = live ? live.meta.runs.length : 0;
  const parts = f.title.split(/(\d+%)/);
  let seen = 0;
  const titleHtml = parts.map((t: string) => (/^\d+%$/.test(t) ? `<mark class="${seen++ === 0 ? "c" : "r"}">${t}</mark>` : esc(t))).join("");
  const listedN = state.all.filter((p: P) => p.cg).length;
  const stillLive = (m.authorityCodes.M ?? 0) + (m.authorityCodes.F ?? 0) + (m.authorityCodes.MF ?? 0);

  app.innerHTML = `
  <header class="top"><div class="wrap">
    <a class="brand" href="#top"><svg width="26" height="26" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#12161a"/><circle cx="11" cy="16" r="5" fill="none" stroke="#dc4328" stroke-width="2.6"/><path d="M16 16h11M23 16v5M27 16v3" stroke="#f4f0e7" stroke-width="2.6" stroke-linecap="round" fill="none"/></svg><span>Still in <em>Control</em></span></a>
    <nav><a href="#findings">Findings</a><a href="#cohorts">Cohorts</a><a href="#live">Live tracker</a><a href="#tokens">Tokens</a><a href="#method">Method</a></nav>
    <a class="cgtag" href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">Data by CoinGecko API</a>
  </div></header>
  <main id="top">
    <div class="wrap hero reveal">
      <div>
        <div class="kicker">A cohort study of new Solana pools</div>
        <h1>${titleHtml}</h1>
        <p class="deck">${esc(f.sub)} Every pool here was born on an open venue, where the token's creator chose whether to keep the mint and freeze authority. We read that choice from Solana and followed the money for 7 days with ${CGLINK} pool data.</p>
        <div class="scope"><div class="seg-btns" id="scope"><button data-s="fresh" class="${state.scope === "fresh" ? "on" : ""}">New launches</button><button data-s="all" class="${state.scope === "all" ? "on" : ""}">Include tokens already on CoinGecko</button></div><span class="fine">${listedN} of ${state.all.length} gated pools belong to tokens CoinGecko already lists as coins. They are older tokens that opened a new pool.</span></div>
      </div>
      <aside class="ledger">
        <h3>The ledger</h3>
        <dl>
          <div class="row"><dt>Read from Solana and CoinGecko</dt><span class="lead"></span><dd>${esc(etTime(m.readAt))}</dd></div>
          <div class="row"><dt>Pool age at the read</dt><span class="lead"></span><dd>${m.windowHours[0] / 24} to ${m.windowHours[1] / 24} days</dd></div>
          <div class="row"><dt>Tokens checked on Solana</dt><span class="lead"></span><dd>${num(m.universeTokens)}</dd></div>
          <div class="row"><dt>Found with a live authority</dt><span class="lead"></span><dd>${num(stillLive)}</dd></div>
          <div class="row"><dt>Gated pools compared</dt><span class="lead"></span><dd><span class="ctl">${c.control.length}</span> / <span class="rev">${c.revoked.length}</span></dd></div>
          <div class="row"><dt>Live tracker</dt><span class="lead"></span><dd>${live ? `${liveRuns} run${liveRuns === 1 ? "" : "s"} since ${esc(etDate(live.meta.startedAt))}` : "not started"}</dd></div>
        </dl>
        <p class="note">Gated pools are the ones that traded at least ${usd(m.thresholds.gateFirstDayVolumeUsd)} in their first day. The live tracker only holds data it has collected itself, starting on the date above.</p>
      </aside>
    </div>

    <section id="findings"><div class="wrap">
      <div class="sh"><span class="no">01 / FINDINGS</span><div><h2>Do pools survive when the keys stay live?</h2></div><p>Two groups of pools that traded in their first day. One group's tokens can still be minted or frozen by whoever holds the key. The other group's cannot. The charts follow both for a week.</p></div>
      <div class="figs">
        <figure class="fig wide reveal">
          <header><span class="t">Still trading, hour by hour</span><span class="n">FIG. 1</span></header>
          <p class="sub">Share of pools whose trailing 24 hours of volume is at least ${usd(m.thresholds.aliveVolumeUsd)}, from day 1 to day 7.</p>
          <div class="legend"><span><i style="background:${CTL}"></i>Still in control (n = ${c.control.length})</span><span><i style="background:${REV}"></i>Revoked (n = ${c.revoked.length})</span></div>
          <div class="chartbox" id="f1"></div>
          <div class="stats" id="f1s"></div>
          <figcaption>Bands are 95% Wilson intervals. Day 1 is 100% by construction, because that is how a pool passes the gate. Price and volume: ${CGLINK} onchain pool OHLCV. Authority status: Solana mint accounts.</figcaption>
        </figure>
        <figure class="fig reveal">
          <header><span class="t">How far from the peak</span><span class="n">FIG. 2</span></header>
          <p class="sub">Median fall from each pool's highest hourly price so far. The band is the middle half of pools.</p>
          <div class="chartbox" id="f2"></div>
          <div class="stats" id="f2s"></div>
          <figcaption>Hourly closing price in USD, base token. Price: ${CGLINK} onchain pool OHLCV.</figcaption>
        </figure>
        <figure class="fig reveal">
          <header><span class="t">What liquidity is left</span><span class="n">FIG. 3</span></header>
          <p class="sub">Reserve in each pool at the time of the read, which is ${m.windowHours[0] / 24} to ${m.windowHours[1] / 24} days after launch.</p>
          <div id="f3"></div>
          <div class="verdict-note" id="f3s"></div>
          <figcaption>Pool reserve in USD, both sides. Liquidity: ${CGLINK} onchain pools. Pulled means under ${usd(m.thresholds.pulledReserveUsd)}.</figcaption>
        </figure>
      </div>
    </div></section>

    <section id="cohorts"><div class="wrap">
      <div class="sh"><span class="no">02 / COHORTS</span><div><h2>Who is in each group</h2></div><p>Authority status splits further than keep or revoke. This table breaks the gated pools out by which key is still live, and checks the one thing that could fake the result: the venue.</p></div>
      <div class="card-tbl reveal" id="codes"></div>
      <div class="figs" style="margin-top:22px">
        <figure class="fig"><header><span class="t">Same venue, same week</span><span class="n">CONTROL FOR VENUE</span></header>
        <p class="sub">Venues with at least 5 gated pools in both groups. Share still trading at day 7.</p><div id="venues"></div><figcaption>If the groups only differ because they trade on different venues, they will agree here.</figcaption></figure>
        <figure class="fig"><header><span class="t">How the sample was drawn</span><span class="n">FUNNEL</span></header>
        <p class="sub">Authority status is how pools were sampled, so these counts do not describe how common each kind is.</p><div id="funnel"></div></figure>
      </div>
    </div></section>

    <section id="live"><div class="wrap">
      <div class="sh"><span class="no">03 / LIVE TRACKER</span><div><h2>The dataset that keeps growing</h2></div><p>The backfill above looks back. This tracker looks forward. Every run enrolls pools born in the last ${STUDY.liveEnrollMaxAgeHours} hours, reads their authority from Solana at birth, and records their reserve from ${CGLINK} on each run.</p></div>
      <div id="livebox"></div>
    </div></section>

    <section id="tokens"><div class="wrap">
      <div class="sh"><span class="no">04 / TOKENS</span><div><h2>Every pool, one by one</h2></div><p>Open any pool to see its price and volume for the first 7 days, which keys it holds, and a fresh read from Solana. Or check any mint yourself.</p></div>
      <div class="tools">
        <div class="seg-btns" id="flt"><button data-f="all" class="on">All</button><button data-f="control">Still in control</button><button data-f="revoked">Revoked</button></div>
        <input type="search" id="q" placeholder="Search symbol, name or mint" />
      </div>
      <div class="card-tbl"><table class="tbl rows" id="tt"></table><div class="more" id="more"></div></div>
      <div class="fig" style="margin-top:22px">
        <header><span class="t">Check any Solana mint now</span><span class="n">LIVE</span></header>
        <p class="sub">Reads the mint account from Solana and the token's pools from CoinGecko, then says which cohort it would fall in.</p>
        <form class="probe" id="probe"><input id="pin" placeholder="Paste a Solana token mint" autocomplete="off" spellcheck="false" /><button class="btn" type="submit">Check</button></form>
        <div class="probe-out" id="pout"></div>
      </div>
    </div></section>

    <section id="method"><div class="wrap">
      <div class="sh"><span class="no">05 / METHOD</span><div><h2>How this was measured</h2></div></div>
      <div class="method" id="methodtext"></div>
    </div></section>
  </main>
  <footer class="foot"><div class="wrap"><div>Price, volume and pool data by <a class="cg" href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">CoinGecko API</a>. Mint accounts read from the Solana blockchain. Built by ArkNet Digital.</div><div class="mono muted">Not financial advice. Open source, MIT.</div></div></footer>
  <div id="veil"></div><aside id="drawer" aria-hidden="true"></aside>`;

  figures(c);
  codesTable(c);
  venues(c);
  funnel();
  liveBox();
  tokensTable();
  methodText();
  bind();
}

/* ---------- figures */
function figures(c: any) {
  const T = STUDY.hours;
  const hov = (id: string, series: Series[], o: LineOpts, head: (x: number) => string) => {
    const box = document.getElementById(id)!;
    box.innerHTML = lineChart(series, o);
    attachHover(box.querySelector("svg") as SVGSVGElement, o, series, head);
  };
  // fig 1
  const ac = aliveCurve(c.control);
  const ar = aliveCurve(c.revoked);
  const o1: LineOpts = { id: "c1", xMin: 24, xMax: T, yMin: 0, yMax: 1, xTicks: [24, 48, 72, 96, 120, 144, 168], yTicks: [0, 0.25, 0.5, 0.75, 1], xFmt: (x) => `${x / 24}d`, yFmt: (y) => pct(y), marks: [{ x: 48, label: "48 h" }, { x: 168, label: "7 d" }] };
  const s1: Series[] = [
    { key: "c", label: "Still in control", color: CTL, pts: ac.map((a) => [a.T, a.p]), band: ac.map((a) => [a.T, a.lo, a.hi]) },
    { key: "r", label: "Revoked", color: REV, pts: ar.map((a) => [a.T, a.p]), band: ar.map((a) => [a.T, a.lo, a.hi]) },
  ];
  hov("f1", s1, o1, (x) => `Hour ${Math.round(x)} (${(x / 24).toFixed(1)} days)`);
  const cs = c.controlSummary, rs = c.revokedSummary;
  const stat = (k: string, a: string, b: string, s: string) => `<div class="stat"><div class="k">${k}</div><div class="v">${vsPair(a, b)}</div><div class="s">${s}</div></div>`;
  document.getElementById("f1s")!.innerHTML =
    stat("Still trading at 48 h", pct(cs.alive[48].p), pct(rs.alive[48].p), `95% range ${ci(cs.alive[48])} vs ${ci(rs.alive[48])}`) +
    stat("Still trading at 7 d", pct(cs.alive[T].p), pct(rs.alive[T].p), `95% range ${ci(cs.alive[T])} vs ${ci(rs.alive[T])}`) +
    stat("Volume kept at 7 d, median", pct(cs.retention[T]), pct(rs.retention[T]), "of each pool's first-day volume");
  // fig 2
  const xs = Array.from({ length: T }, (_, i) => i + 1);
  const o2: LineOpts = { id: "c2", w: 520, h: 330, xMin: 1, xMax: T, yMin: -1, yMax: 0, xTicks: [1, 48, 96, 144, 168], yTicks: [-1, -0.75, -0.5, -0.25, 0], xFmt: (x) => (x === 1 ? "0" : `${x / 24}d`), yFmt: (y) => pct(y), marks: [{ x: 48, label: "48 h" }] };
  const s2: Series[] = [
    { key: "c", label: "Still in control", color: CTL, pts: xs.map((x) => [x, cs.ddMedian[x - 1]]), band: xs.map((x) => [x, cs.ddLo[x - 1], cs.ddHi[x - 1]]) },
    { key: "r", label: "Revoked", color: REV, pts: xs.map((x) => [x, rs.ddMedian[x - 1]]), band: xs.map((x) => [x, rs.ddLo[x - 1], rs.ddHi[x - 1]]) },
  ];
  hov("f2", s2, o2, (x) => `Hour ${Math.round(x)}`);
  document.getElementById("f2s")!.innerHTML =
    `<div class="stat"><div class="k">Down 90% by 48 h</div><div class="v">${vsPair(pct(cs.collapsed[48].p), pct(rs.collapsed[48].p))}</div></div>` +
    `<div class="stat"><div class="k">Down 90% by 7 d</div><div class="v">${vsPair(pct(cs.collapsed[T].p), pct(rs.collapsed[T].p))}</div></div><div class="stat"></div>`;
  // fig 3
  const bar = (cls: string, label: string, list: P[]) => {
    const b = liquidityBands(list);
    const segs: [string, number, string][] = [["s1", b.pulled, "Pulled"], ["s2", b.thin, "Thin"], ["s3", b.holds, "Holds"], ["s4", b.deep, "Deep"]];
    return `<div class="lq ${cls}"><div><div class="lab"><span>${label}</span><span class="mono muted">n = ${b.n}</span></div><div class="bar">${segs.map(([k, v, t]) => `<div class="seg ${k}" style="flex:${Math.max(v, 0.0001)} 1 0" title="${t}: ${v}">${v / (b.n || 1) >= 0.07 ? pct(v / b.n) : ""}</div>`).join("")}</div></div></div>`;
  };
  document.getElementById("f3")!.innerHTML = bar("ctl", "Still in control", c.control) + bar("rev", "Revoked", c.revoked) +
    `<div class="lqkey"><span>Pulled: under ${usd(STUDY.pulledReserveUsd)}</span><span>Thin: ${usd(STUDY.pulledReserveUsd)} to $1k</span><span>Holds: $1k to $10k</span><span>Deep: $10k and up</span></div>`;
  document.getElementById("f3s")!.innerHTML = `Median reserve now: <span class="ctl">${usd(cs.reserveMedian)}</span> still in control, <span class="rev">${usd(rs.reserveMedian)}</span> revoked.`;
}

/* ---------- cohort tables */
function codesTable(c: any) {
  const rows = ["none", "M", "F", "MF"].map((code) => {
    const list = c.gated.filter((p: P) => p.ag === code);
    const sm = summarize(list);
    const cls = code === "none" ? "revoked" : "control";
    const few = list.length < MIN_N ? ` <span class="ci">n under ${MIN_N}, read with care</span>` : "";
    return `<tr><td><span class="chip ${cls}">${CODE_LABEL[code]}</span>${few}</td><td class="num">${list.length}</td><td class="num">${list.length ? `${pct(sm.alive[48].p)}<span class="ci">${ci(sm.alive[48])}</span>` : "n/a"}</td><td class="num">${list.length ? `${pct(sm.alive[STUDY.hours].p)}<span class="ci">${ci(sm.alive[STUDY.hours])}</span>` : "n/a"}</td><td class="num">${list.length ? pct(sm.collapsed[STUDY.hours].p) : "n/a"}</td><td class="num">${list.length ? usd(sm.firstDayMedian) : "n/a"}</td><td class="num">${list.length ? usd(sm.reserveMedian) : "n/a"}</td><td class="num">${list.length ? pct(sm.pulled.p) : "n/a"}</td></tr>`;
  }).join("");
  document.getElementById("codes")!.innerHTML = `<table class="tbl"><thead><tr><th>Authority status</th><th class="num">Pools</th><th class="num">Trading at 48 h</th><th class="num">Trading at 7 d</th><th class="num">Down 90% by 7 d</th><th class="num">First-day volume, median</th><th class="num">Reserve now, median</th><th class="num">Liquidity pulled</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function venues(c: any) {
  const v = byVenue(c.gated, 5);
  document.getElementById("venues")!.innerHTML = v.length
    ? `<table class="tbl"><thead><tr><th>Venue</th><th class="num"><span class="ctl">Still in control</span></th><th class="num"><span class="rev">Revoked</span></th></tr></thead><tbody>${v.map((r: any) => `<tr><td>${esc(dexName(r.dex))}</td><td class="num">${pct(r.control.p)}<span class="ci">n = ${r.control.n}</span></td><td class="num">${pct(r.revoked.p)}<span class="ci">n = ${r.revoked.n}</span></td></tr>`).join("")}</tbody></table>`
    : `<div class="empty">No venue has 5 gated pools in both groups yet.</div>`;
}

function funnel() {
  const m = state.study.meta;
  const lp = m.launchpad;
  const lpLive = (lp.authorityCodes.M ?? 0) + (lp.authorityCodes.F ?? 0) + (lp.authorityCodes.MF ?? 0);
  const rows: [string, string][] = [
    [`Open-venue pools born ${m.windowHours[0] / 24} to ${m.windowHours[1] / 24} days before the read`, num(m.universePools)],
    ["Distinct tokens, one pool each (the earliest)", num(m.universeTokens)],
    ["With a live mint or freeze authority", `${num(m.sampled.controlAvailable)}`],
    ["Revoked, available", num(m.sampled.revokedAvailable)],
    ["Hourly history pulled: still in control, all", num(m.sampled.control)],
    [`Hourly history pulled: revoked, random sample (seed ${m.seed})`, num(m.sampled.revoked)],
    [`Gate passed (at least ${usd(m.thresholds.gateFirstDayVolumeUsd)} in day 1): still in control`, num(m.gated.control)],
    ["Gate passed: revoked", num(m.gated.revoked)],
    ["Of those, tokens already listed as coins on CoinGecko (left out of the default view)", `${num(m.listedOnCoingecko.control)} and ${num(m.listedOnCoingecko.revoked)}`],
  ];
  document.getElementById("funnel")!.innerHTML = `<table class="tbl"><tbody>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join("")}</tbody></table>` +
    (lp.tokens ? `<p class="fine" style="margin-top:12px">For contrast, ${num(lp.tokens)} tokens sampled from launchpad venues (pump.fun and similar) in the same age band: ${num(lpLive)} kept a live authority.</p>` : "");
}

/* ---------- live tracker */
function liveBox() {
  const el = document.getElementById("livebox")!;
  const live = state.live;
  if (!live || !live.pools.length) { el.innerHTML = `<div class="empty"><b>The tracker has not collected anything yet.</b> Run <span class="mono">npm run snapshot</span> to start it.</div>`; return; }
  const pools = live.pools;
  const ctl = pools.filter((p: P) => cohortOf(p.ag) === "control");
  const rev = pools.filter((p: P) => cohortOf(p.ag) === "revoked");
  const sc = summarizeLive(ctl), sr = summarizeLive(rev);
  const first = Math.min(...pools.map((p: P) => p.created));
  const reached48 = Math.max(sc.ages[48].reached, sr.ages[48].reached);
  const since = etTime(live.meta.startedAt);
  const runs = live.meta.runs.length;
  const curveC = liveCurve(ctl), curveR = liveCurve(rev);
  let chart = "";
  if (curveC.length > 1 && curveR.length > 1) {
    const maxAge = Math.max(curveC[curveC.length - 1].age, curveR[curveR.length - 1].age, 24);
    const o: LineOpts = { id: "cl", w: 560, h: 300, xMin: 0, xMax: maxAge, yMin: 0, yMax: 1.2, xTicks: [0, 24, 48, 72, 96, 120, 144, 168].filter((t) => t <= maxAge), yTicks: [0, 0.4, 0.8, 1.2], xFmt: (x) => (x === 0 ? "0" : `${x / 24}d`), yFmt: (y) => `${Math.round(y * 100)}%` };
    const ser: Series[] = [
      { key: "c", label: "Still in control", color: CTL, pts: curveC.map((p: any) => [p.age, Math.min(1.2, p.median)] as [number, number]) },
      { key: "r", label: "Revoked", color: REV, pts: curveR.map((p: any) => [p.age, Math.min(1.2, p.median)] as [number, number]) },
    ];
    chart = `<div class="chartbox" id="fl">${lineChart(ser, o)}</div>`;
    setTimeout(() => attachHover(document.querySelector("#fl svg") as SVGSVGElement, o, ser, (x) => `Pool age ${Math.round(x)} h`), 0);
  } else {
    chart = `<div class="empty"><b>Too early for a curve.</b> A line needs pools at several ages. The oldest tracked pool is ${ageText((Date.now() / 1000 - first) / 3600)} old. The first pools reach 48 hours on ${esc(etTime(first + 48 * 3600))}, and 7 days on ${esc(etTime(first + 168 * 3600))}.</div>`;
  }
  const row = (age: number, label: string) => {
    const a = sc.ages[age], b = sr.ages[age];
    return `<tr><td>${label}</td><td class="num">${a.reached}</td><td class="num">${a.reached ? pct(a.kept.p) : "n/a"}</td><td class="num">${b.reached}</td><td class="num">${b.reached ? pct(b.kept.p) : "n/a"}</td></tr>`;
  };
  el.innerHTML = `<div class="livegrid">
    <figure class="fig"><header><span class="t">Reserve against reserve at first sight</span><span class="n">FIG. 4</span></header>
      <p class="sub">Median of each pool's reserve divided by its reserve when the tracker first saw it, by pool age in 6 hour buckets.</p>${chart}
      <figcaption>Collection started ${esc(since)}. ${runs} run${runs === 1 ? "" : "s"} so far. Reserve: ${CGLINK} onchain pools. Authority: Solana, read when the pool was enrolled.</figcaption></figure>
    <figure class="fig"><header><span class="t">Where the tracker stands</span><span class="n">COUNTS</span></header>
      <div class="stats" style="grid-template-columns:repeat(2,1fr)"><div class="stat"><div class="k">Pools tracked</div><div class="v">${pools.length}</div><div class="s"><span class="ctl">${ctl.length}</span> still in control, <span class="rev">${rev.length}</span> revoked</div></div><div class="stat"><div class="k">Reached 48 h</div><div class="v">${reached48}</div><div class="s">${reached48 ? "enough to start reading" : "none yet"}</div></div></div>
      <table class="tbl"><thead><tr><th>Pool age</th><th class="num ctl">Seen</th><th class="num ctl">Kept half</th><th class="num rev">Seen</th><th class="num rev">Kept half</th></tr></thead><tbody>${row(24, "24 hours")}${row(48, "48 hours")}${row(168, "7 days")}</tbody></table>
      <figcaption>Kept half means the reserve is at least 50% of what it was at first sight. Pools enter at under ${STUDY.liveEnrollMaxAgeHours} hours old with at least ${usd(STUDY.liveEnrollMinReserveUsd)} of reserve. Numbers under ${MIN_N} pools are shown but not compared.</figcaption></figure>
  </div>`;
}

/* ---------- token board */
function visible(): P[] {
  const q = state.q.trim().toLowerCase();
  let list = state.pools.filter((p: P) => (state.filter === "all" || cohortOf(p.ag) === state.filter) && (!q || p.sym.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || p.mint.toLowerCase().includes(q)));
  const key = state.sort;
  list = [...list].sort((a: P, b: P) => {
    const ra = state.rows.get(a.pool), rb = state.rows.get(b.pool);
    const va = key === "sym" ? a.sym.toLowerCase() : key === "cohort" ? ra.cohort : ra[key];
    const vb = key === "sym" ? b.sym.toLowerCase() : key === "cohort" ? rb.cohort : rb[key];
    return va < vb ? -state.dir : va > vb ? state.dir : 0;
  });
  return list;
}

function tokensTable() {
  const list = visible();
  const th = (k: string, label: string, cls = "") => `<th data-sort="${k}" class="${cls} ${state.sort === k ? "on" : ""}">${label}${state.sort === k ? (state.dir === -1 ? " ↓" : " ↑") : ""}</th>`;
  const rows = list.slice(0, state.shown).map((p: P) => {
    const r = state.rows.get(p.pool);
    const col = r.cohort === "control" ? CTL : REV;
    return `<tr data-pool="${p.pool}"><td class="sym">${esc(p.sym)}<small>${esc(p.name)}</small></td><td><span class="chip ${r.cohort}">${r.cohort === "control" ? "Still in control" : "Revoked"}</span></td><td>${esc(dexName(p.dex))}</td><td class="num">${usd(r.first)}</td><td>${spark(p.price, col)}</td><td class="num">${r.alive7 ? "yes" : "no"}</td><td class="num">${pct(r.dd7)}</td><td class="num">${r.res >= 0 ? usd(r.res) : "n/a"}</td></tr>`;
  }).join("");
  document.getElementById("tt")!.innerHTML = `<thead><tr>${th("sym", "Token")}${th("cohort", "Cohort")}<th>Venue</th>${th("first", "First-day volume", "num")}<th>7 days</th>${th("alive7", "Trading at 7 d", "num")}${th("dd7", "From peak at 7 d", "num")}${th("res", "Reserve now", "num")}</tr></thead><tbody>${rows}</tbody>`;
  document.getElementById("more")!.innerHTML = list.length > state.shown ? `<button class="btn ghost" id="moreb">Show 40 more (${list.length - state.shown} left)</button>` : `<span class="fine">${list.length} pool${list.length === 1 ? "" : "s"}</span>`;
}

/* ---------- drawer */
function authFacts(p: { ma: string | null; fa: string | null; prog: string; ext?: string[] }, now = false) {
  const addr = (a: string | null) => (a ? `<span class="live-t">Live</span> <a class="mono" href="https://solscan.io/account/${a}" target="_blank" rel="noopener">${shortAddr(a)}</a>` : `<span class="revoked-t">Revoked</span>`);
  return `<div class="facts"><div class="f"><span class="k">Mint authority${now ? " now" : ""}</span><span class="v">${addr(p.ma)}</span></div><div class="f"><span class="k">Freeze authority${now ? " now" : ""}</span><span class="v">${addr(p.fa)}</span></div><div class="f"><span class="k">Token program</span><span class="v">${esc(p.prog)}</span></div><div class="f"><span class="k">Extensions</span><span class="v">${p.ext && p.ext.length ? p.ext.map((e) => `<span class="ext">${esc(e)}</span>`).join("") : "none"}</span></div></div>`;
}

function openDrawer(poolId: string) {
  const p = state.pools.find((x: P) => x.pool === poolId);
  if (!p) return;
  const r = state.rows.get(p.pool);
  const col = r.cohort === "control" ? CTL : REV;
  const T = STUDY.hours;
  const peakI = p.price.reduce((b: number, x: number, i: number) => (x > p.price[b] ? i : b), 0);
  const d = document.getElementById("drawer")!;
  d.innerHTML = `<button class="close" id="dclose" aria-label="Close">×</button>
    <span class="chip ${r.cohort}">${r.cohort === "control" ? "Still in control" : "Revoked"}</span>
    <h2>${esc(p.sym)}</h2><div class="muted">${esc(p.name)} · ${esc(dexName(p.dex))} · pool opened ${esc(etTime(p.created))}</div>
    <div class="sec"><h4>First 7 days</h4>${tokenChart(p.price, p.vol, col)}
      <p class="fine">Log price on top, hourly volume below on a square-root scale. Source: ${CGLINK} onchain pool OHLCV. Hour 0 is the clock hour the pool opened in.</p></div>
    <div class="sec"><h4>The numbers</h4><div class="dstats">
      <div class="f"><span class="k">First-day volume</span><span class="v">${usd(r.first)}</span></div>
      <div class="f"><span class="k">Volume, day 7</span><span class="v">${usd(p.vol.slice(144, 168).reduce((a: number, b: number) => a + b, 0))}</span></div>
      <div class="f"><span class="k">Trading at 7 d</span><span class="v">${r.alive7 ? "Yes" : "No"}</span></div>
      <div class="f"><span class="k">Peak</span><span class="v">hour ${peakI}</span></div>
      <div class="f"><span class="k">From peak at 7 d</span><span class="v">${pct(r.dd7)}</span></div>
      <div class="f"><span class="k">Reserve at the read</span><span class="v">${r.res >= 0 ? usd(r.res) : "n/a"}</span></div></div></div>
    <div class="sec"><h4>Authority, read from Solana ${esc(etDate(state.study.meta.readAt))}</h4>${authFacts(p)}
      <div style="margin-top:14px"><button class="btn ghost" id="reread">Read it from Solana again now</button></div><div id="reout" class="probe-out"></div></div>
    <p class="fine" style="margin-top:26px"><a href="https://www.geckoterminal.com/solana/pools/${p.pool}" target="_blank" rel="noopener">Pool on GeckoTerminal</a> · <a href="https://solscan.io/token/${p.mint}" target="_blank" rel="noopener">Token on Solscan</a> · Mint <span class="mono">${esc(p.mint)}</span><br>Data by ${CGLINK}.</p>`;
  d.classList.add("open"); d.setAttribute("aria-hidden", "false");
  document.getElementById("veil")!.classList.add("open");
  document.getElementById("dclose")!.onclick = closeDrawer;
  document.getElementById("reread")!.onclick = async () => {
    const out = document.getElementById("reout")!;
    out.innerHTML = `<span class="fine">Reading the mint account...</span>`;
    try {
      const j = await (await fetch(`/api/token?mint=${p.mint}`)).json();
      if (j.error) throw new Error(j.error);
      const changed = (j.code !== p.ag);
      out.innerHTML = authFacts({ ma: j.mintAuthority, fa: j.freezeAuthority, prog: j.program, ext: j.extensions }, true) + `<p class="fine">${changed ? "This differs from the study read." : "Same as the study read."} Checked ${esc(etTime(Date.parse(j.checkedAt) / 1000))}.</p>`;
    } catch (e) { out.innerHTML = `<span class="fine">${esc((e as Error).message)}</span>`; }
  };
}
function closeDrawer() {
  document.getElementById("drawer")!.classList.remove("open");
  document.getElementById("veil")!.classList.remove("open");
}

/* ---------- live mint probe */
async function probe(mint: string) {
  const out = document.getElementById("pout")!;
  out.innerHTML = `<span class="fine">Reading Solana and CoinGecko...</span>`;
  try {
    const res = await fetch(`/api/token?mint=${encodeURIComponent(mint)}`);
    const j = await res.json();
    if (j.error) throw new Error(j.error);
    const pools = (j.pools as any[]).map((q) => `<tr><td>${esc(q.name)}</td><td>${esc(q.dex)}${q.open ? "" : ` <span class="ci">launchpad or closed venue</span>`}</td><td class="num">${q.ageDays ?? "n/a"} d</td><td class="num">${usd(q.reserveUsd)}</td><td class="num">${usd(q.volume24hUsd)}</td></tr>`).join("");
    out.innerHTML = `<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:6px"><span class="chip ${j.cohort}">${esc(j.cohortLabel)}</span><span class="muted">${esc(j.codeLabel)}</span></div>${authFacts({ ma: j.mintAuthority, fa: j.freezeAuthority, prog: j.program, ext: j.extensions }, true)}
      ${pools ? `<table class="tbl" style="margin-top:12px"><thead><tr><th>Pool</th><th>Venue</th><th class="num">Age</th><th class="num">Reserve</th><th class="num">24h volume</th></tr></thead><tbody>${pools}</tbody></table>` : `<p class="fine">CoinGecko lists no pools for this mint.</p>`}
      <p class="fine">Checked ${esc(etTime(Date.parse(j.checkedAt) / 1000))}. Pools: ${CGLINK}. Mint account: Solana.</p>`;
  } catch (e) { out.innerHTML = `<span class="fine">${esc((e as Error).message)}</span>`; }
}

/* ---------- method */
function methodText() {
  const m = state.study.meta;
  const listedAll = state.all.filter((p: P) => p.cg).length;
  const t = m.thresholds;
  document.getElementById("methodtext")!.innerHTML = `
  <h3>The question</h3>
  <p>When a token's creator keeps the mint authority, they can print more supply. When they keep the freeze authority, they can freeze any holder's balance. Both are common ways for a token to go bad. Do pools whose tokens still carry those keys fail faster than pools whose tokens do not?</p>
  <h3>Which pools</h3>
  <p>Solana pools on open venues (${m.venues.map((v: string) => esc(dexName(v))).join(", ")}), where anyone can open a pool for any mint. Launchpad pools such as pump.fun are left out of the comparison on purpose: the launchpad revokes both keys when it creates the token, so they cannot show a difference. The backfill takes every open-venue pool opened ${m.windowHours[0] / 24} to ${m.windowHours[1] / 24} days before the read, so each has a full 7 days of history. Where one token has several pools, the earliest is used. The pool list comes from the ${CGLINK} onchain megafilter.</p>
  <h3>Who is in which group</h3>
  <p>Solana's mint account for the token says whether the mint authority and freeze authority are set. Still in control means at least one is. Revoked means neither is. A live key was live at launch, because a revoked key cannot come back. A revoked key may have been revoked after launch, not at it. That makes the revoked group slightly flattering to revocation, and the live tracker below fixes it by reading authority at birth.</p>
  <h3>New pool, old token</h3>
  <p>A new pool is not always a new token. Some tokens that CoinGecko already lists as coins opened a fresh pool in the window, and they behave nothing like a launch. The page defaults to new launches only, which leaves those out, and a switch at the top brings them back. ${listedAll} of the ${state.all.length} gated pools are such tokens.</p>
  <h3>The gate</h3>
  <p>A pool enters the comparison only if it traded at least ${usd(t.gateFirstDayVolumeUsd)} in its first day. Most new pools never do, and a pool nobody trades has nothing to survive. The gate uses first-day volume, which neither group knew in advance, so it does not favor either one.</p>
  <h3>Survival and drawdown</h3>
  <ul><li>Still trading at hour T means the 24 hours before T carried at least ${usd(t.aliveVolumeUsd)} of volume.</li><li>Drawdown is the hourly close divided by the highest close so far, minus one. A collapse is ${pct(t.collapseDrawdown)} or worse.</li><li>Liquidity left is the pool reserve at the read, in USD. Pulled is under ${usd(t.pulledReserveUsd)}.</li><li>Intervals are 95% Wilson intervals. The page states a difference only when both groups have at least ${MIN_N} pools and the intervals do not overlap.</li></ul>
  <h3>The sample</h3>
  <p>Every still-in-control pool found was followed. The revoked group is a random sample of ${m.sampled.revoked} from ${num(m.sampled.revokedAvailable)}, drawn with a fixed seed (${m.seed}). Because the groups were sampled this way, the page compares what happens inside each group and says nothing about how common each kind of token is.</p>
  <h3>What this does not show</h3>
  <p>Association is not cause. A creator who keeps a key may also be less careful or less committed, and the study cannot separate those. Volume can be wash traded, and a pool can look alive with little real demand. Authority is read at one moment. Pool reserve is only known now, not through the week, and a few pools report reserves in the billions that come from prices nobody could trade at. They stay in, and the medians do not move for them. For liquidity over time, see the live tracker, which records reserve each run from the start.</p>
  <h3>Data and attribution</h3>
  <p>Pool lists, hourly price and volume, and reserves come from ${CGLINK}. Mint accounts come from Solana through <span class="mono">getMultipleAccounts</span>. Nothing is signed and no wallet is connected. The code and the dataset are in the repository.</p>`;
}

/* ---------- events */
function bind() {
  document.getElementById("scope")!.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest("button"); if (b) setScope(b.dataset.s as "fresh" | "all"); });
  document.getElementById("flt")!.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b) return;
    state.filter = b.dataset.f as any; state.shown = 40;
    document.querySelectorAll("#flt button").forEach((x) => x.classList.toggle("on", x === b));
    tokensTable();
  });
  (document.getElementById("q") as HTMLInputElement).addEventListener("input", (e) => { state.q = (e.target as HTMLInputElement).value; state.shown = 40; tokensTable(); });
  document.getElementById("tt")!.addEventListener("click", (e) => {
    const th = (e.target as HTMLElement).closest("th[data-sort]") as HTMLElement | null;
    if (th) { const k = th.dataset.sort!; if (state.sort === k) state.dir = (state.dir * -1) as 1 | -1; else { state.sort = k; state.dir = -1; } tokensTable(); return; }
    const tr = (e.target as HTMLElement).closest("tr[data-pool]") as HTMLElement | null;
    if (tr) openDrawer(tr.dataset.pool!);
  });
  document.getElementById("more")!.addEventListener("click", (e) => { if ((e.target as HTMLElement).id === "moreb") { state.shown += 40; tokensTable(); } });
  document.getElementById("veil")!.addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
  document.getElementById("probe")!.addEventListener("submit", (e) => { e.preventDefault(); const v = (document.getElementById("pin") as HTMLInputElement).value.trim(); if (v) probe(v); });
}

app.innerHTML = `<div class="loading">Reading the dataset...</div>`;
load().catch((e) => { app.innerHTML = `<div class="loading">Could not load the dataset: ${esc(String(e))}</div>`; });
void median; void wilson; void verdict;
