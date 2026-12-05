// Hand-built SVG charts. No chart library: each figure is a few paths, so the
// weight stays small and the typography stays under control.

export interface Series {
  key: string;
  label: string;
  color: string;
  pts: [number, number][];
  band?: [number, number, number][]; // x, lo, hi
  dashed?: boolean;
}

export interface LineOpts {
  w?: number;
  h?: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xTicks: number[];
  yTicks: number[];
  xFmt: (x: number) => string;
  yFmt: (y: number) => string;
  marks?: { x: number; label: string }[];
  log?: boolean;
  id: string;
}

const M = { l: 46, r: 120, t: 18, b: 34 };

export function lineChart(series: Series[], o: LineOpts): string {
  const w = o.w ?? 760;
  const h = o.h ?? 340;
  const iw = w - M.l - M.r;
  const ih = h - M.t - M.b;
  const ty = (y: number) => (o.log ? Math.log10(Math.max(y, o.yMin)) : y);
  const lo = ty(o.yMin);
  const hi = ty(o.yMax);
  const X = (x: number) => M.l + ((x - o.xMin) / (o.xMax - o.xMin)) * iw;
  const Y = (y: number) => M.t + (1 - (ty(y) - lo) / (hi - lo)) * ih;
  const path = (pts: [number, number][]) => pts.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("");
  const bandPath = (b: [number, number, number][]) => {
    const up = b.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[2]).toFixed(1)}`).join("");
    const dn = [...b].reverse().map((p) => `L${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("");
    return `${up}${dn}Z`;
  };
  const grid = o.yTicks.map((t) => `<g><line x1="${M.l}" x2="${w - M.r}" y1="${Y(t)}" y2="${Y(t)}" class="gl"/><text x="${M.l - 10}" y="${Y(t) + 4}" class="ay" text-anchor="end">${o.yFmt(t)}</text></g>`).join("");
  const xs = o.xTicks.map((t) => `<g><line x1="${X(t)}" x2="${X(t)}" y1="${M.t + ih}" y2="${M.t + ih + 5}" class="gl2"/><text x="${X(t)}" y="${h - 10}" class="ax" text-anchor="middle">${o.xFmt(t)}</text></g>`).join("");
  const marks = (o.marks ?? []).map((m) => `<g><line x1="${X(m.x)}" x2="${X(m.x)}" y1="${M.t}" y2="${M.t + ih}" class="mk"/><text x="${X(m.x) - 6}" y="${M.t + 12}" class="mkt" text-anchor="end">${m.label}</text></g>`).join("");
  const bands = series.filter((s) => s.band).map((s) => `<path d="${bandPath(s.band!)}" fill="${s.color}" opacity=".13"/>`).join("");
  const lines = series.map((s) => `<path d="${path(s.pts)}" fill="none" stroke="${s.color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" ${s.dashed ? 'stroke-dasharray="5 5"' : ""}/>`).join("");
  // direct labels at the right end, nudged apart
  const ends = series.map((s) => ({ s, y: Y(s.pts[s.pts.length - 1][1]) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 30) ends[i].y = ends[i - 1].y + 30;
  const labels = ends.map((e) => {
    const last = e.s.pts[e.s.pts.length - 1];
    return `<g><circle cx="${X(last[0])}" cy="${Y(last[1])}" r="4" fill="${e.s.color}"/><text x="${w - M.r + 12}" y="${e.y - 2}" class="dl" fill="${e.s.color}">${e.s.label}</text><text x="${w - M.r + 12}" y="${e.y + 13}" class="dv">${o.yFmt(last[1])}</text></g>`;
  }).join("");
  return `<svg viewBox="0 0 ${w} ${h}" class="chart" id="${o.id}" role="img" data-w="${w}" data-h="${h}">${grid}${xs}${marks}${bands}${lines}${labels}<line class="cross" x1="0" x2="0" y1="${M.t}" y2="${M.t + ih}" style="opacity:0"/><rect class="hit" x="${M.l}" y="${M.t}" width="${iw}" height="${ih}" fill="transparent"/></svg>`;
}

/** Hover readout for a lineChart: a crosshair and a small card. */
export function attachHover(svg: SVGSVGElement, o: LineOpts, series: Series[], fmtHead: (x: number) => string) {
  const w = Number(svg.dataset.w);
  const iw = w - M.l - M.r;
  const hit = svg.querySelector(".hit") as SVGRectElement;
  const cross = svg.querySelector(".cross") as SVGLineElement;
  const tip = document.createElement("div");
  tip.className = "tip";
  svg.parentElement!.append(tip);
  const at = (s: Series, x: number) => {
    let best = s.pts[0];
    for (const p of s.pts) if (Math.abs(p[0] - x) < Math.abs(best[0] - x)) best = p;
    return best;
  };
  const move = (e: MouseEvent) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * w;
    const x = o.xMin + ((px - M.l) / iw) * (o.xMax - o.xMin);
    const cx = M.l + ((Math.min(o.xMax, Math.max(o.xMin, x)) - o.xMin) / (o.xMax - o.xMin)) * iw;
    cross.setAttribute("x1", String(cx));
    cross.setAttribute("x2", String(cx));
    cross.style.opacity = "1";
    tip.innerHTML = `<b>${fmtHead(x)}</b>` + series.map((s) => `<span><i style="background:${s.color}"></i>${s.label}<em>${o.yFmt(at(s, x)[1])}</em></span>`).join("");
    tip.style.opacity = "1";
    const left = (cx / w) * r.width;
    tip.style.left = `${Math.min(r.width - 190, Math.max(0, left + 12))}px`;
  };
  hit.addEventListener("mousemove", move);
  hit.addEventListener("mouseleave", () => { cross.style.opacity = "0"; tip.style.opacity = "0"; });
}

/** Small inline price line for a table row. */
export function spark(vals: number[], color: string, w = 96, h = 26): string {
  const v = vals.map((x) => (x > 0 ? Math.log10(x) : NaN));
  const f = v.filter((x) => Number.isFinite(x));
  if (f.length < 2) return "";
  const lo = Math.min(...f);
  const hi = Math.max(...f);
  const span = hi - lo || 1;
  const d = v.map((x, i) => `${i ? "L" : "M"}${((i / (v.length - 1)) * w).toFixed(1)},${(h - 2 - ((Number.isFinite(x) ? x : lo) - lo) / span * (h - 4)).toFixed(1)}`).join("");
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><path d="${d}" fill="none" stroke="${color}" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
}

/** Drawer chart: log price line over hourly volume bars. */
export function tokenChart(price: number[], vol: number[], color: string): string {
  const w = 560, h = 300, l = 8, r = 8, ph = 170, vh = 70, gap = 26;
  const n = price.length;
  const pv = price.filter((x) => x > 0).map((x) => Math.log10(x));
  const lo = Math.min(...pv), hi = Math.max(...pv);
  const span = hi - lo || 1;
  const X = (i: number) => l + (i / (n - 1)) * (w - l - r);
  const Y = (x: number) => 8 + (1 - (Math.log10(Math.max(x, 1e-30)) - lo) / span) * (ph - 16);
  const d = price.map((x, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(x).toFixed(1)}`).join("");
  const mv = Math.max(...vol, 1);
  const bw = (w - l - r) / n;
  const sq = (v: number) => Math.sqrt(v / mv);
  const bars = vol.map((v, i) => `<rect x="${(X(i) - bw / 2 + 0.3).toFixed(1)}" y="${(ph + gap + vh - sq(v) * vh).toFixed(1)}" width="${Math.max(0.8, bw - 0.6).toFixed(1)}" height="${(sq(v) * vh).toFixed(1)}" fill="${color}" opacity=".6"/>`).join("");
  const mark = (hrs: number, t: string) => `<g><line x1="${X(hrs - 1)}" x2="${X(hrs - 1)}" y1="0" y2="${ph + gap + vh}" class="mk"/><text x="${X(hrs - 1) - 5}" y="${ph + gap + vh + 16}" class="mkt" text-anchor="end">${t}</text></g>`;
  const peak = price.reduce((b, x, i) => (x > price[b] ? i : b), 0);
  return `<svg viewBox="0 0 ${w} ${h + 8}" class="chart tchart"><text x="${l}" y="${ph + gap - 10}" class="ay">Hourly volume (square-root scale)</text><line x1="${l}" x2="${w - r}" y1="${ph + gap + vh}" y2="${ph + gap + vh}" class="gl2"/>${bars}<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/><circle cx="${X(peak)}" cy="${Y(price[peak])}" r="3.5" fill="#12161a"/><text x="${Math.min(w - 60, X(peak) + 7)}" y="${Y(price[peak]) - 6}" class="ay">peak</text>${mark(48, "48h")}${mark(168, "7d")}</svg>`;
}
