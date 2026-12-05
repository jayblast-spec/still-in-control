// @ts-check
// Every threshold and list the study depends on, in one place. The README and
// the methodology section on the page read from these values.

/**
 * Venues where anyone can open a pool for any mint. A launchpad such as
 * pump.fun creates the mint itself and revokes both authorities in the same
 * transaction, so launchpad pools cannot tell us anything about authority.
 */
export const OPEN_VENUES = [
  "raydium", "raydium-clmm", "orca", "meteora", "meteora-damm-v2", "meteora-dlmm-pro",
  "fluxbeam", "saros-amm", "saros-dlmm", "byreal", "pancakeswap-v3-solana", "dexlab",
];

/** Launchpad venues, sampled once per backfill to show the contrast. */
export const LAUNCHPAD_VENUES = [
  "pump-fun", "pumpswap", "raydium-launchlab", "letsbonk-fun", "meteora-dbc", "moonshot", "boop-fun", "stonkfun",
];

export const STUDY = {
  /** Backfill window: pools born between 21 and 7 days before the read. */
  windowHoursMin: 168,
  windowHoursMax: 504,
  /** Megafilter pages stop at roughly 120, so the window is cut into slices. */
  sliceHours: 6,
  /** First-day trading volume a pool needs to count as a market at all. */
  gateFirstDayVolumeUsd: 5000,
  /** Trailing 24 hour volume at or above this means the pool is still trading. */
  aliveVolumeUsd: 1000,
  /** Peak-to-now fall that counts as a collapse. */
  collapseDrawdown: -0.9,
  /** Reserve below this means liquidity is gone. */
  pulledReserveUsd: 100,
  /** Hours of history kept per pool. */
  hours: 168,
  /** Renounced pools sampled for the comparison group, at random with a fixed seed. */
  controlSample: 600,
  seed: 20261205,
  /** Live tracker: enroll pools this young with at least this much reserve. */
  liveEnrollMaxAgeHours: 6,
  liveEnrollMinReserveUsd: 2000,
  liveTrackDays: 8,
};

export const HORIZONS = [24, 48, 72, 96, 120, 144, 168];
