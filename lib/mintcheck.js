// @ts-check
// Live check behind /api/token: any Solana mint, read now. The authority facts
// come straight from Solana, the pools from Coingecko onchain data.

import { coingeckoConfig, tokenPools } from "./coingecko.js";
import { readMints, isMint } from "./solana.js";
import { authCode, cohortOf, CODE_LABEL, COHORT_LABEL } from "./metrics.js";
import { OPEN_VENUES } from "./config.js";

export class UserError extends Error {}

/** @param {string} mint @param {Record<string, string | undefined>} [env] */
export async function checkMint(mint, env = process.env) {
  if (!isMint(mint)) throw new UserError("That is not a Solana mint address.");
  const cfg = coingeckoConfig(env);
  const [mints, pools] = await Promise.all([readMints([mint], env), tokenPools(cfg, mint).catch(() => [])]);
  const info = mints.get(mint);
  if (!info) throw new UserError("That address is not a token mint on Solana mainnet.");
  const code = authCode(info);
  const now = Date.now() / 1000;
  return {
    mint,
    checkedAt: new Date().toISOString(),
    program: info.program,
    decimals: info.decimals,
    extensions: info.extensions,
    mintAuthority: info.mintAuthority,
    freezeAuthority: info.freezeAuthority,
    code,
    codeLabel: CODE_LABEL[code],
    cohort: cohortOf(code),
    cohortLabel: COHORT_LABEL[cohortOf(code)],
    pools: pools
      .map((/** @type {any} */ p) => ({
        pool: p.pool, name: p.name, dex: p.dexName, dexId: p.dex, open: OPEN_VENUES.includes(p.dex),
        ageDays: p.created ? Math.round(((now - p.created) / 86400) * 10) / 10 : null,
        reserveUsd: p.reserveUsd, volume24hUsd: p.volume24hUsd, priceUsd: p.priceUsd,
      }))
      .sort((/** @type {any} */ a, /** @type {any} */ b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0))
      .slice(0, 8),
  };
}
