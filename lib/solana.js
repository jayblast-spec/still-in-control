// @ts-check
// Solana RPC reads. The study asks one question of the chain: for this mint,
// is the mint authority still set, and is the freeze authority still set?
// getMultipleAccounts with jsonParsed returns both for up to 100 mints a call.

import { getJson } from "./http.js";

export const RPC_DEFAULT = "https://api.mainnet-beta.solana.com";
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** @param {string} s */
export const isMint = (s) => B58.test(s);

/**
 * Pulls the authority facts out of one parsed account. Returns null when the
 * account is missing or is not a token mint.
 * @param {any} account value from getMultipleAccounts
 */
export function parseMint(account) {
  const info = account?.data?.parsed?.info;
  if (!info || account?.data?.parsed?.type !== "mint") return null;
  const program = account.owner === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" ? "Token-2022" : "Token";
  /** @type {string[]} */
  const extensions = Array.isArray(info.extensions) ? info.extensions.map((/** @type {any} */ e) => String(e.extension)) : [];
  return {
    program,
    decimals: Number(info.decimals),
    supply: String(info.supply ?? ""),
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
    extensions,
  };
}

/** @typedef {NonNullable<ReturnType<typeof parseMint>>} MintInfo */

/**
 * @param {string[]} mints
 * @param {Record<string, string | undefined>} [env]
 * @returns {Promise<Map<string, MintInfo | null>>}
 */
export async function readMints(mints, env = process.env) {
  const rpc = (env.SOLANA_RPC_URL ?? "").trim() || RPC_DEFAULT;
  /** @type {Map<string, MintInfo | null>} */
  const out = new Map();
  const uniq = [...new Set(mints)];
  for (let i = 0; i < uniq.length; i += 100) {
    const batch = uniq.slice(i, i + 100);
    const d = await getJson(rpc, {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getMultipleAccounts", params: [batch, { encoding: "jsonParsed", commitment: "confirmed" }] }),
    });
    const values = d?.result?.value;
    if (!Array.isArray(values)) throw new Error(`RPC returned no accounts: ${JSON.stringify(d?.error ?? d).slice(0, 160)}`);
    batch.forEach((m, j) => out.set(m, parseMint(values[j])));
  }
  return out;
}
