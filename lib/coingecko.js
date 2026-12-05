// @ts-check
// Coingecko API calls the study makes. Only paid-plan endpoints are used,
// because the onchain megafilter and pool OHLCV are the data core.
//
//   /onchain/pools/megafilter                         the pool universe, by venue and birth time
//   /onchain/networks/solana/pools/{pool}/ohlcv/hour   hourly price and volume for one pool
//   /onchain/networks/solana/pools/multi/{pools}       reserve, volume and price for up to 50 pools
//   /onchain/networks/solana/tokens/{mint}/pools       every pool for one token, for the live check
//   /onchain/networks/solana/tokens/{mint}/info        whether Coingecko lists the token as a coin, holder count

import { getJson } from "./http.js";

/** @param {Record<string, string | undefined>} [env] */
export function coingeckoConfig(env = process.env) {
  /** @type {{plan: string, base: string, headers: Record<string, string>}} */
  let cfg;
  const key = (env.COINGECKO_API_KEY ?? "").trim();
  const plan = (env.COINGECKO_PLAN ?? "pro").toLowerCase();
  if (!key) throw new Error("COINGECKO_API_KEY is not set. The onchain megafilter needs a paid Coingecko plan.");
  if (plan === "demo") cfg = { plan, base: "https://api.coingecko.com/api/v3", headers: { "x-cg-demo-api-key": key } };
  else cfg = { plan, base: "https://pro-api.coingecko.com/api/v3", headers: { "x-cg-pro-api-key": key } };
  return cfg;
}

/** @typedef {ReturnType<typeof coingeckoConfig>} Cfg */

/** @param {any} v */
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };

/**
 * Reads one pool resource from an onchain response into the shape the study keeps.
 * @param {any} p pool resource
 * @param {Map<string, any>} tokens included token resources by id
 * @param {Map<string, string>} dexes dex id to name
 */
export function parsePool(p, tokens, dexes) {
  const a = p.attributes ?? {};
  const base = tokens.get(p.relationships?.base_token?.data?.id);
  const quote = tokens.get(p.relationships?.quote_token?.data?.id);
  const dexId = p.relationships?.dex?.data?.id ?? "";
  return {
    pool: String(a.address),
    name: String(a.name ?? ""),
    dex: dexId,
    dexName: dexes.get(dexId) ?? dexId,
    created: a.pool_created_at ? Math.floor(Date.parse(a.pool_created_at) / 1000) : null,
    mint: base?.attributes?.address ?? null,
    symbol: base?.attributes?.symbol ?? String(a.name ?? "").split(" / ")[0],
    tokenName: base?.attributes?.name ?? null,
    decimals: base?.attributes?.decimals ?? null,
    quoteSymbol: quote?.attributes?.symbol ?? String(a.name ?? "").split(" / ")[1] ?? null,
    reserveUsd: num(a.reserve_in_usd),
    volume24hUsd: num(a.volume_usd?.h24),
    priceUsd: num(a.base_token_price_usd),
    fdvUsd: num(a.fdv_usd),
    buys24h: a.transactions?.h24?.buys ?? null,
    sells24h: a.transactions?.h24?.sells ?? null,
  };
}

/** @param {any} d @returns {{tokens: Map<string, any>, dexes: Map<string, string>}} */
function included(d) {
  const tokens = new Map();
  const dexes = new Map();
  for (const x of d?.included ?? []) {
    if (x.type === "token") tokens.set(x.id, x);
    if (x.type === "dex") dexes.set(x.id, x.attributes?.name ?? x.id);
  }
  return { tokens, dexes };
}

/**
 * One page of the megafilter. Returns [] past the last page.
 * @param {Cfg} cfg
 * @param {{dexes: string[], hourMin?: number, hourMax?: number, page: number, reserveMin?: number, sort?: string}} q
 */
export async function megafilter(cfg, q) {
  const u = new URLSearchParams({
    networks: "solana",
    dexes: q.dexes.join(","),
    sort: q.sort ?? "pool_created_at_desc",
    page: String(q.page),
    include: "base_token,quote_token,dex",
  });
  if (q.hourMin !== undefined) u.set("pool_created_hour_min", String(q.hourMin));
  if (q.hourMax !== undefined) u.set("pool_created_hour_max", String(q.hourMax));
  if (q.reserveMin !== undefined) u.set("reserve_in_usd_min", String(q.reserveMin));
  const d = await getJson(`${cfg.base}/onchain/pools/megafilter?${u}`, { headers: cfg.headers });
  const inc = included(d);
  return (d.data ?? []).map((/** @type {any} */ p) => parsePool(p, inc.tokens, inc.dexes));
}

/**
 * Every page of one megafilter slice, newest first.
 * @param {Cfg} cfg
 * @param {{dexes: string[], hourMin?: number, hourMax: number, reserveMin?: number, maxPages?: number}} q
 */
export async function megafilterSlice(cfg, q) {
  const out = [];
  for (let page = 1; page <= (q.maxPages ?? 125); page++) {
    const rows = await megafilter(cfg, { ...q, page });
    out.push(...rows);
    if (rows.length < 20) break;
  }
  return out;
}

/**
 * Parses an OHLCV list into hourly volume and a carried-forward price, indexed
 * from the start of the clock hour the pool was created in.
 * @param {any[][]} list candles [ts, o, h, l, c, v]
 * @param {number} created pool creation, unix seconds
 * @param {number} hours how many hours to keep
 */
export function hourlySeries(list, created, hours) {
  const h0 = Math.floor(created / 3600) * 3600;
  const vol = new Array(hours).fill(0);
  /** @type {(number|null)[]} */
  const close = new Array(hours).fill(null);
  /** @type {number|null} */
  let firstOpen = null;
  let firstIdx = Infinity;
  for (const c of list) {
    const idx = Math.round((Number(c[0]) - h0) / 3600);
    if (idx < 0 || idx >= hours) continue;
    vol[idx] = Number(c[5]) || 0;
    close[idx] = Number(c[4]) || null;
    if (idx < firstIdx) { firstIdx = idx; firstOpen = Number(c[1]) || null; }
  }
  /** @type {number[]} */
  const price = [];
  let last = firstOpen;
  for (let i = 0; i < hours; i++) {
    if (close[i] !== null) last = close[i];
    price.push(last ?? 0);
  }
  return { vol, price, firstIdx: Number.isFinite(firstIdx) ? firstIdx : null };
}

/**
 * Hourly OHLCV for one pool across the first `hours` hours of its life.
 * @param {Cfg} cfg @param {string} pool @param {number} created @param {number} hours
 */
export async function poolHourly(cfg, pool, created, hours) {
  const h0 = Math.floor(created / 3600) * 3600;
  const u = new URLSearchParams({
    aggregate: "1",
    limit: String(hours + 1),
    currency: "usd",
    token: "base",
    before_timestamp: String(h0 + hours * 3600),
  });
  const d = await getJson(`${cfg.base}/onchain/networks/solana/pools/${pool}/ohlcv/hour?${u}`, { headers: cfg.headers });
  return hourlySeries(d?.data?.attributes?.ohlcv_list ?? [], created, hours);
}

/**
 * Current reserve, volume and price for up to 50 pools at a time.
 * @param {Cfg} cfg @param {string[]} pools
 */
export async function poolsMulti(cfg, pools) {
  const out = [];
  for (let i = 0; i < pools.length; i += 30) {
    const batch = pools.slice(i, i + 30);
    const d = await getJson(`${cfg.base}/onchain/networks/solana/pools/multi/${batch.join(",")}?include=base_token,dex`, { headers: cfg.headers });
    const inc = included(d);
    for (const p of d.data ?? []) out.push(parsePool(p, inc.tokens, inc.dexes));
  }
  return out;
}

/** All pools Coingecko lists for one mint, newest page first (the live check).
 * @param {Cfg} cfg @param {string} mint */
export async function tokenPools(cfg, mint) {
  const d = await getJson(`${cfg.base}/onchain/networks/solana/tokens/${mint}/pools?include=base_token,quote_token,dex&page=1`, { headers: cfg.headers });
  const inc = included(d);
  return (d.data ?? []).map((/** @type {any} */ p) => parsePool(p, inc.tokens, inc.dexes));
}

/**
 * Token facts the study uses to tell an established token from a fresh launch:
 * whether Coingecko lists it as a coin, and how many holders it has.
 * @param {Cfg} cfg @param {string} mint
 */
export async function tokenInfo(cfg, mint) {
  const d = await getJson(`${cfg.base}/onchain/networks/solana/tokens/${mint}/info`, { headers: cfg.headers });
  const a = d?.data?.attributes ?? {};
  return {
    coingeckoId: /** @type {string|null} */ (a.coingecko_coin_id ?? null),
    holders: /** @type {number|null} */ (a.holders?.count ?? null),
  };
}
