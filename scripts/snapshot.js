// @ts-check
// The growing dataset. Each run:
//   1. enrolls open-venue pools born in the last 6 hours (up to 24 after a missed
//      run) with at least $2,000 of reserve, and reads their mint accounts from Solana on the spot, so the
//      authority status is the status at birth;
//   2. re-reads reserve, volume and price for every tracked pool younger than
//      8 days from Coingecko, and appends one observation each;
//   3. re-reads the mint accounts of tracked pools and logs any authority that
//      changed.
// It appends to public/data/live.json and never rewrites history. The file's
// meta lists every run, so the page and the README can say exactly how long
// data has been collected.
//
//   npm run snapshot

import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { coingeckoConfig, megafilterSlice, poolsMulti } from "../lib/coingecko.js";
import { readMints } from "../lib/solana.js";
import { OPEN_VENUES, STUDY } from "../lib/config.js";
import { authCode } from "../lib/metrics.js";

const log = (/** @type {string} */ m) => console.log(`${new Date().toISOString().slice(11, 19)} ${m}`);
const cfg = coingeckoConfig();
const path = "public/data/live.json";
const now = Math.floor(Date.now() / 1000);

/** @type {{meta: {startedAt: number|null, runs: number[], venues: string[], enroll: object}, pools: any[]}} */
const data = existsSync(path)
  ? JSON.parse(readFileSync(path, "utf8"))
  : { meta: { startedAt: null, runs: [], venues: OPEN_VENUES, enroll: {} }, pools: [] };

// 1. enroll
const known = new Set(data.pools.map((p) => p.pool));
const knownMints = new Set(data.pools.map((p) => p.mint));
// Normally the last 6 hours. After a gap between runs, reach back far enough to
// cover it, up to 24 hours, so a missed run does not leave a hole in the cohort.
const lastRun = data.meta.runs.length ? data.meta.runs[data.meta.runs.length - 1] : now;
const reach = Math.min(24, Math.max(STUDY.liveEnrollMaxAgeHours, Math.ceil((now - lastRun) / 3600) + 1));
const fresh = await megafilterSlice(cfg, { dexes: OPEN_VENUES, hourMax: reach, reserveMin: STUDY.liveEnrollMinReserveUsd, maxPages: 40 });
const candidates = fresh.filter((r) => r.mint && r.created && !known.has(r.pool) && !knownMints.has(r.mint));
const mints = await readMints(candidates.map((r) => r.mint));
let enrolled = 0;
for (const r of candidates) {
  const info = mints.get(r.mint);
  if (!info || knownMints.has(r.mint)) continue;
  knownMints.add(r.mint);
  data.pools.push({
    pool: r.pool, mint: r.mint, sym: r.symbol, name: r.tokenName ?? r.symbol, dex: r.dex, created: r.created,
    ag: authCode(info), ma: info.mintAuthority, fa: info.freezeAuthority, prog: info.program,
    enrolled: now, res0: Math.round(r.reserveUsd ?? 0), obs: [], changes: [],
  });
  enrolled++;
}
log(`enrolled ${enrolled} new pools, looking back ${reach}h (${fresh.length} fresh pools seen, ${candidates.length} new candidates)`);

// 2. observe
const active = data.pools.filter((p) => now - p.created < STUDY.liveTrackDays * 86400);
const seen = new Map((await poolsMulti(cfg, active.map((p) => p.pool))).map((r) => [r.pool, r]));
for (const p of active) {
  const r = seen.get(p.pool);
  p.obs.push(r ? [now, r.reserveUsd === null ? null : Math.round(r.reserveUsd), r.volume24hUsd === null ? null : Math.round(r.volume24hUsd), r.priceUsd === null ? null : Number(r.priceUsd.toPrecision(4))] : [now, null, null, null]);
}
log(`observed ${seen.size} of ${active.length} active pools`);

// 3. authority changes
const re = await readMints(active.map((p) => p.mint));
let changed = 0;
for (const p of active) {
  const info = re.get(p.mint);
  if (!info) continue;
  const code = authCode(info);
  const last = p.changes.length ? p.changes[p.changes.length - 1][1] : p.ag;
  if (code !== last) { p.changes.push([now, code]); changed++; }
}
if (changed) log(`${changed} tracked tokens changed an authority since the last run`);

data.meta.startedAt ??= now;
data.meta.runs.push(now);
data.meta.enroll = { maxAgeHours: STUDY.liveEnrollMaxAgeHours, minReserveUsd: STUDY.liveEnrollMinReserveUsd, venues: OPEN_VENUES };
mkdirSync("public/data", { recursive: true });
writeFileSync(path, JSON.stringify(data));
log(`wrote ${path}: ${data.pools.length} pools tracked, ${data.meta.runs.length} runs since ${new Date((data.meta.startedAt ?? now) * 1000).toISOString()}`);
