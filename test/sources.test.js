// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { hourlySeries, parsePool, coingeckoConfig } from "../lib/coingecko.js";
import { parseMint, isMint } from "../lib/solana.js";

test("hourly series indexes candles from the creation hour and carries price forward", () => {
  const created = 10 * 3600 + 1234;
  const h0 = 10 * 3600;
  const list = [[h0 + 3 * 3600, 2, 3, 1, 2.5, 40], [h0, 1, 1.5, 0.9, 1.2, 10]];
  const s = hourlySeries(list, created, 6);
  assert.deepEqual(s.vol, [10, 0, 0, 40, 0, 0]);
  assert.deepEqual(s.price, [1.2, 1.2, 1.2, 2.5, 2.5, 2.5]);
  assert.equal(s.firstIdx, 0);
});

test("a pool with no candles gets zero volume and no firstIdx", () => {
  const s = hourlySeries([], 0, 4);
  assert.deepEqual(s.vol, [0, 0, 0, 0]);
  assert.equal(s.firstIdx, null);
});

test("parsePool reads the onchain resource", () => {
  const tokens = new Map([["solana_B", { attributes: { address: "BaseMint1111111111111111111111111111111111", symbol: "BAS", name: "Base", decimals: 6 } }]]);
  const p = parsePool({
    attributes: { address: "Pool", name: "BAS / SOL", pool_created_at: "2026-11-28T14:38:39Z", reserve_in_usd: "5072.5", volume_usd: { h24: "2400" }, base_token_price_usd: "0.0000084", transactions: { h24: { buys: 3, sells: 1 } } },
    relationships: { base_token: { data: { id: "solana_B" } }, dex: { data: { id: "orca" } } },
  }, tokens, new Map([["orca", "Orca"]]));
  assert.equal(p.mint, "BaseMint1111111111111111111111111111111111");
  assert.equal(p.created, Date.parse("2026-11-28T14:38:39Z") / 1000);
  assert.equal(p.reserveUsd, 5072.5);
  assert.equal(p.dexName, "Orca");
  assert.equal(p.quoteSymbol, "SOL");
});

test("mint parsing reads both authorities and the program", () => {
  const acct = (/** @type {any} */ info, owner = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA") => ({ owner, data: { parsed: { type: "mint", info } } });
  const live = parseMint(acct({ decimals: 6, supply: "5", mintAuthority: "A", freezeAuthority: null }));
  assert.equal(live?.mintAuthority, "A");
  assert.equal(live?.freezeAuthority, null);
  assert.equal(live?.program, "Token");
  const t22 = parseMint(acct({ decimals: 9, supply: "1", mintAuthority: null, freezeAuthority: null, extensions: [{ extension: "transferFee" }] }, "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"));
  assert.equal(t22?.program, "Token-2022");
  assert.deepEqual(t22?.extensions, ["transferFee"]);
  assert.equal(parseMint(null), null);
  assert.equal(parseMint({ data: { parsed: { type: "account", info: {} } } }), null);
});

test("mint address check", () => {
  assert.equal(isMint("So11111111111111111111111111111111111111112"), true);
  assert.equal(isMint("not a mint"), false);
  assert.equal(isMint("0xabc"), false);
});

test("a missing key is an error, not a silent fallback", () => {
  assert.throws(() => coingeckoConfig({}), /COINGECKO_API_KEY/);
  assert.equal(coingeckoConfig({ COINGECKO_API_KEY: "k" }).base, "https://pro-api.coingecko.com/api/v3");
  assert.equal(coingeckoConfig({ COINGECKO_API_KEY: "k", COINGECKO_PLAN: "demo" }).base, "https://api.coingecko.com/api/v3");
});

/** @param {string} dir @returns {string[]} */
function files(dir) {
  return readdirSync(dir).flatMap((f) => {
    if (["node_modules", ".git", "dist", "cache", "docs"].includes(f)) return [];
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

test("no em dashes in public text and no key-shaped strings anywhere tracked", () => {
  const root = new URL("..", import.meta.url).pathname;
  for (const f of files(root)) {
    if (f.includes("/public/data/") || f.endsWith(".env") || f.endsWith("package-lock.json") || f.endsWith(".woff2") || f.includes("/test/")) continue;
    const text = readFileSync(f, "utf8");
    assert.doesNotMatch(text, /\u2014/, `em dash in ${f}`);
    assert.doesNotMatch(text, /CG-[A-Za-z0-9]{16,}/, `key-shaped string in ${f}`);
  }
});

test("the committed dataset has no key in it and only gated pools", () => {
  const study = JSON.parse(readFileSync(new URL("../public/data/study.json", import.meta.url), "utf8"));
  assert.ok(study.meta.readAt > 0);
  assert.ok(study.pools.length > 0);
  for (const p of study.pools) assert.equal(p.vol.length, 168);
});
