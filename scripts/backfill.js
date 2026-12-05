// @ts-check
// Builds public/data/study.json: the backfilled cohort study.
//
// What it reads, in order:
//   1. Coingecko megafilter: every open-venue Solana pool born 7 to 21 days
//      before this run, in 6 hour slices because one query stops near page 120.
//   2. Solana RPC: the mint account of each pool's base token, for the
//      authorities as they are now.
//   3. Coingecko pool OHLCV: hourly price and volume for the first 168 hours of
//      every "still in control" pool and a seeded random sample of "revoked"
//      pools. Authority status is the sampling stratum, so the comparison is
//      between cohorts. Cohort sizes say nothing about how common each kind is.
//
//   npm run backfill            full run, about 10 minutes
//   npm run backfill -- --quick two slices and a small sample, about a minute

import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { coingeckoConfig, megafilterSlice, poolHourly, tokenInfo } from "../lib/coingecko.js";
import { readMints } from "../lib/solana.js";
import { OPEN_VENUES, LAUNCHPAD_VENUES, STUDY } from "../lib/config.js";
import { authCode, cohortOf, passesGate } from "../lib/metrics.js";

const quick = process.argv.includes("--quick");
const cfg = coingeckoConfig();
const log = (/** @type {string} */ m) => console.log(`${new Date().toISOString().slice(11, 19)} ${m}`);

/** Small seeded generator so the sample is the same on every run with the same pools.
 * @param {number} seed */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const readAt = Math.floor(Date.now() / 1000);

// 1. universe
const slices = [];
for (let h = STUDY.windowHoursMin; h < STUDY.windowHoursMax; h += STUDY.sliceHours) slices.push(h);
const useSlices = quick ? slices.slice(0, 2) : slices;
/** @type {Map<string, any>} */
const byPool = new Map();
for (const h of useSlices) {
  const rows = await megafilterSlice(cfg, { dexes: OPEN_VENUES, hourMin: h, hourMax: h + STUDY.sliceHours });
  for (const r of rows) if (r.mint && r.created) byPool.set(r.pool, r);
  log(`slice ${h}-${h + STUDY.sliceHours}h ago: ${rows.length} pools, ${byPool.size} so far`);
}
// one pool per token: the earliest
/** @type {Map<string, any>} */
const byMint = new Map();
for (const r of [...byPool.values()].sort((a, b) => a.created - b.created)) if (!byMint.has(r.mint)) byMint.set(r.mint, r);
const universe = [...byMint.values()];
log(`universe: ${byPool.size} pools, ${universe.length} distinct tokens`);

// 2. authorities
const mints = await readMints(universe.map((r) => r.mint));
const withAuth = universe.map((r) => ({ ...r, info: mints.get(r.mint) ?? null })).filter((r) => r.info);
for (const r of withAuth) r.ag = authCode(r.info);
const unreadable = universe.length - withAuth.length;
const codes = /** @type {Record<string, number>} */ ({});
for (const r of withAuth) codes[r.ag] = (codes[r.ag] ?? 0) + 1;
log(`authorities read: ${JSON.stringify(codes)}, ${unreadable} accounts were not readable mints`);

/** @type {Record<string, Record<string, number>>} */
const byDex = {};
for (const r of withAuth) { (byDex[r.dex] ??= {})[r.ag] = (byDex[r.dex][r.ag] ?? 0) + 1; }

// launchpad contrast: one 6 hour slice of launchpad pools, same age window
/** @type {Record<string, number>} */
const lpCodes = {};
let lpN = 0;
try {
  const lp = await megafilterSlice(cfg, { dexes: LAUNCHPAD_VENUES, hourMin: STUDY.windowHoursMin, hourMax: STUDY.windowHoursMin + 3, maxPages: quick ? 3 : 40 });
  const lpm = await readMints([...new Set(lp.map((r) => r.mint).filter(Boolean))]);
  for (const info of lpm.values()) if (info) { const c = authCode(info); lpCodes[c] = (lpCodes[c] ?? 0) + 1; lpN++; }
  log(`launchpad contrast: ${lpN} tokens ${JSON.stringify(lpCodes)}`);
} catch (e) { log(`launchpad contrast skipped: ${String(e).slice(0, 120)}`); }

// 3. sample and OHLCV
const control = withAuth.filter((r) => cohortOf(r.ag) === "control");
const revokedAll = withAuth.filter((r) => cohortOf(r.ag) === "revoked");
const rnd = mulberry32(STUDY.seed);
const shuffled = [...revokedAll].sort((a, b) => a.pool.localeCompare(b.pool)).map((r) => ({ r, k: rnd() })).sort((a, b) => a.k - b.k).map((x) => x.r);
const sampleSize = quick ? 40 : STUDY.controlSample;
const revokedSample = shuffled.slice(0, sampleSize);
const toFetch = [...control.slice(0, quick ? 25 : Infinity), ...revokedSample];
log(`OHLCV for ${control.length} still-in-control pools and ${revokedSample.length} of ${revokedAll.length} revoked pools`);

mkdirSync("cache", { recursive: true });
const cachePath = "cache/ohlcv.json";
/** @type {Record<string, {vol:number[], price:number[]}>} */
const cache = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, "utf8")) : {};
let done = 0;
let failed = 0;
for (const r of toFetch) {
  if (!cache[r.pool]) {
    try {
      const s = await poolHourly(cfg, r.pool, r.created, STUDY.hours);
      cache[r.pool] = {
        vol: s.vol.map((x) => Math.round(x)),
        price: s.price.map((x) => Number(x.toPrecision(4))),
      };
    } catch (e) { failed++; log(`ohlcv failed for ${r.pool}: ${String(e).slice(0, 100)}`); }
  }
  if (++done % 50 === 0) { log(`  ${done}/${toFetch.length}`); writeFileSync(cachePath, JSON.stringify(cache)); }
}
writeFileSync(cachePath, JSON.stringify(cache));

// 3b. token facts for the pools that pass the gate: is the token already a Coingecko coin?
const infoPath = "cache/info.json";
/** @type {Record<string, {coingeckoId: string|null, holders: number|null}>} */
const infoCache = existsSync(infoPath) ? JSON.parse(readFileSync(infoPath, "utf8")) : {};
let infoFailed = 0;
for (const r of toFetch) {
  const s = cache[r.pool];
  if (!s || s.vol.slice(0, 24).reduce((a, b) => a + b, 0) < STUDY.gateFirstDayVolumeUsd || infoCache[r.mint]) continue;
  try { infoCache[r.mint] = await tokenInfo(cfg, r.mint); } catch (e) { infoFailed++; log(`token info failed for ${r.mint}: ${String(e).slice(0, 100)}`); }
}
writeFileSync(infoPath, JSON.stringify(infoCache));

// 4. write
/** @type {any[]} */
const rows = [];
for (const r of toFetch) {
  const s = cache[r.pool];
  if (!s) continue;
  rows.push({
    pool: r.pool, mint: r.mint, sym: r.symbol, name: r.tokenName ?? r.symbol, dex: r.dex, created: r.created,
    ag: r.ag, ma: r.info.mintAuthority, fa: r.info.freezeAuthority, prog: r.info.program, ext: r.info.extensions,
    cg: infoCache[r.mint]?.coingeckoId ?? null, holders: infoCache[r.mint]?.holders ?? null,
    vol: s.vol, price: s.price, res: r.reserveUsd === null ? null : Math.round(r.reserveUsd), v24: r.volume24hUsd === null ? null : Math.round(r.volume24hUsd),
  });
}
const gated = rows.filter(passesGate);
const gatedBy = (/** @type {string} */ c) => gated.filter((p) => cohortOf(p.ag) === c).length;
const listedBy = (/** @type {string} */ c) => gated.filter((p) => cohortOf(p.ag) === c && p.cg).length;
const sampledBy = (/** @type {string} */ c) => rows.filter((p) => cohortOf(p.ag) === c).length;
const out = {
  meta: {
    readAt, readAtIso: new Date(readAt * 1000).toISOString(),
    windowHours: [STUDY.windowHoursMin, STUDY.windowHoursMax],
    venues: OPEN_VENUES,
    universePools: byPool.size, universeTokens: universe.length, unreadable,
    authorityCodes: codes, byDex,
    launchpad: { tokens: lpN, authorityCodes: lpCodes, venues: LAUNCHPAD_VENUES },
    sampled: { control: sampledBy("control"), revoked: sampledBy("revoked"), revokedAvailable: revokedAll.length, controlAvailable: control.length },
    gated: { control: gatedBy("control"), revoked: gatedBy("revoked") },
    listedOnCoingecko: { control: listedBy("control"), revoked: listedBy("revoked") },
    ohlcvFailed: failed, infoFailed,
    thresholds: { gateFirstDayVolumeUsd: STUDY.gateFirstDayVolumeUsd, aliveVolumeUsd: STUDY.aliveVolumeUsd, collapseDrawdown: STUDY.collapseDrawdown, pulledReserveUsd: STUDY.pulledReserveUsd },
    seed: STUDY.seed, quick,
  },
  pools: gated,
};
mkdirSync("public/data", { recursive: true });
writeFileSync("public/data/study.json", JSON.stringify(out));
log(`wrote public/data/study.json: ${gated.length} gated pools (${out.meta.gated.control} in control, ${out.meta.gated.revoked} revoked)`);
