// @ts-check
// Fetch wrapper shared by the collector, the API route and the tests.
// Each host gets its own queue with a minimum gap between calls, so a long
// collection run stays well inside the plan's rate limit even when another
// process shares the same key. A 429 or 5xx is retried with backoff. Keys
// travel in headers only, never in a URL or a log line.

/** @type {Map<string, {next: number, chain: Promise<void>}>} */
const lanes = new Map();

/** Minimum milliseconds between calls, per host. */
const GAP = {
  "pro-api.coingecko.com": Number(process.env.SIC_GAP_CG ?? 260),
  "api.coingecko.com": 2600,
  "api.mainnet-beta.solana.com": Number(process.env.SIC_GAP_RPC ?? 700),
};

/** @param {string} host */
function waitTurn(host) {
  const gap = GAP[/** @type {keyof typeof GAP} */ (host)] ?? 250;
  let lane = lanes.get(host);
  if (!lane) { lane = { next: 0, chain: Promise.resolve() }; lanes.set(host, lane); }
  const l = lane;
  const turn = l.chain.then(async () => {
    const now = Date.now();
    if (l.next > now) await sleep(l.next - now);
    l.next = Date.now() + gap;
  });
  l.chain = turn.catch(() => {});
  return turn;
}

/** @param {number} ms */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class HttpError extends Error {
  /** @param {number} status @param {string} url @param {string} message */
  constructor(status, url, message) {
    super(`HTTP ${status} from ${url.split("?")[0]}: ${message}`);
    this.status = status;
    this.url = url;
  }
}

/**
 * @param {string} url
 * @param {{headers?: Record<string,string>, method?: string, body?: string, timeoutMs?: number, retries?: number}} [init]
 * @returns {Promise<any>}
 */
export async function getJson(url, init = {}) {
  const host = new URL(url).host;
  const retries = init.retries ?? 6;
  /** @type {unknown} */
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await waitTurn(host);
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), init.timeoutMs ?? 25000);
    try {
      const res = await fetch(url, {
        method: init.method ?? "GET",
        headers: {
          accept: "application/json",
          "user-agent": "still-in-control/0.1 (+https://github.com/jayblast-spec/still-in-control)",
          ...(init.body ? { "content-type": "application/json" } : {}),
          ...init.headers,
        },
        body: init.body,
        signal: ctl.signal,
      });
      const text = await res.text();
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const ra = Number(res.headers.get("retry-after"));
        await sleep(ra > 0 ? ra * 1000 : Math.min(30000, 4000 * (attempt + 1)));
        continue;
      }
      /** @type {any} */
      let data;
      try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 300) }; }
      if (!res.ok) {
        const msg = data?.status?.error_message ?? data?.error ?? data?.errors?.[0]?.title ?? text.slice(0, 200);
        throw new HttpError(res.status, url, String(msg));
      }
      return data;
    } catch (e) {
      lastErr = e;
      if (e instanceof HttpError) throw e;
      if (attempt < retries) await sleep(1500 * (attempt + 1));
    } finally {
      clearTimeout(t);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
