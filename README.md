# Still in Control

Do new Solana pools survive when the token's keys stay live?

A Solana token has two keys that can hurt the people holding it. The mint authority can print more supply. The freeze authority can freeze anyone's balance. Most creators revoke both. Some keep one or both. Still in Control is a cohort study of new pools on Solana: it splits them by whether the token's mint or freeze authority is still live, follows each pool's volume, price and liquidity for 48 hours and 7 days, and shows the cohorts, the survival and drawdown charts, a per-token drill-down and the full method on one page.

It is for traders and researchers who want to know if "authority still live" is a real warning sign or only a habit of the careful, and for anyone building a token screener.

Built for the Analytics, Data and Media track of the Long Tail hackathon (CoinGecko API x Superteam), December 2026. Everything in this repository was written from 5 December 2026. It is a new project and not an extension of an older one.

![The study](docs/screenshots/1-study.png)

## What it does

- Reads every Solana pool born on an open venue (Raydium, Orca, Meteora and others, where anyone can list any mint) 7 to 21 days before the read, from the CoinGecko onchain megafilter.
- Reads each pool's base token mint account from Solana and sorts it into **Still in control** (mint or freeze authority live) or **Revoked** (both gone).
- Pulls hourly price and volume for each pool's first 7 days from CoinGecko, and compares the two cohorts: share still trading at every hour, how far each pool fell from its peak, and how much liquidity is left.
- Writes the headline from the data. The wording follows what the intervals allow, and the page says "not a difference" when that is the honest answer.
- Controls for the two things that could fake a result: the venue (a same-venue table) and old tokens that merely opened a new pool (a switch, on by default, that leaves out tokens CoinGecko already lists as coins).
- Runs a live tracker that keeps growing. Each run enrolls pools born in the last 6 hours, reads their authority from Solana at birth, and records their reserve from CoinGecko again on every later run.
- Opens any pool in a drawer: 7 days of price and volume, which keys it holds, and a fresh read from Solana. Any mint can also be checked live through `/api/token`.

![Survival, hour by hour](docs/screenshots/2-survival.png)

## Run it

Needs Node.js 22 or newer and a CoinGecko API key on a paid plan (Analyst or above), because the onchain megafilter is a paid endpoint.

```
git clone https://github.com/jayblast-spec/still-in-control.git
cd still-in-control
npm install
cp .env.example .env        # put your COINGECKO_API_KEY in it
npm run dev                 # http://localhost:5173, reads the committed dataset
```

The repository ships with a dataset, so the site works without a key. The key is for the collectors and the live `/api/token` check.

```
npm run backfill            # rebuilds public/data/study.json, about 8 minutes
npm run backfill -- --quick # a two-slice smoke test, about a minute
npm run snapshot            # appends one run to public/data/live.json, about 30 seconds
npm test                    # unit tests
npm run typecheck
```

### Keeping the dataset growing

`npm run snapshot` only ever appends. `docs/snapshot-workflow.yml` is a ready GitHub Actions workflow that runs it every 6 hours and commits the result. Copy it to `.github/workflows/snapshot.yml` and add a `COINGECKO_API_KEY` repository secret to switch it on. It is not enabled in this repository. Any scheduler that runs the command and commits `public/data/live.json` does the same job. A Vercel cron cannot, because a Vercel function has nowhere durable to write the file. If a run is missed, the next one looks back far enough to cover the gap, up to 24 hours.

### Deploy to Vercel

Import the repository. The framework is detected as Vite and `api/token.js` deploys as a function. Add `COINGECKO_API_KEY` and `COINGECKO_PLAN=pro` as environment variables. It fits the free tier.

## How Coingecko API is used

CoinGecko data is the study. Every pool in it, every price and volume figure and every liquidity number comes from CoinGecko's onchain endpoints.

| What | Endpoint | Used for |
|---|---|---|
| Pool universe | `/onchain/pools/megafilter` | All open-venue Solana pools born in a window, in 6 hour slices (one query stops near page 120), with reserve, volume, DEX and creation time. Filtered by `dexes`, `pool_created_hour_min` and `pool_created_hour_max`. The live tracker also uses `reserve_in_usd_min`. A second query samples launchpad venues for the contrast. |
| Pool OHLCV | `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | Hourly price and volume for the first 168 hours of each pool: first-day volume (the gate), still-trading, drawdown. |
| Pools, multi | `/onchain/networks/solana/pools/multi/{pools}` | Reserve, 24 hour volume and price for every tracked pool, on each live-tracker run. |
| Token pools | `/onchain/networks/solana/tokens/{mint}/pools` | The pools for any mint in the live check. |
| Token info | `/onchain/networks/solana/tokens/{mint}/info` | Whether CoinGecko lists the token as a coin, which marks an old token that opened a new pool. |

CoinGecko is credited on the page wherever its data appears: in the header, in the caption of every figure, in the drawer and in the footer. The collector spaces its calls 260 ms apart, so a full backfill stays near 230 calls a minute and leaves room for other work on the same key. A 429 is retried with backoff.

## How Solana is used

- `getMultipleAccounts` with `jsonParsed` encoding reads the mint account of every token in the study, 100 at a time. The mint account says whether the mint authority and the freeze authority are set, the token program (SPL Token or Token-2022) and any Token-2022 extensions. That is the variable the whole study splits on, and it comes from the chain, not from an indexer.
- The live tracker reads the mint accounts of new pools at enrollment, so a tracked token's authority is the one it launched with, and re-reads them on each run to log any authority that changed.
- `/api/token` and the "Read it from Solana again now" button in the drawer read a mint live.
- Nothing is signed and no wallet is connected.

## How the study is built

1. **Pools.** Open venues only, because launchpads such as pump.fun revoke both keys when they create the token and so cannot show a difference. In the backfill read, 793 launchpad tokens sampled in the same age band all had both keys revoked. One pool per token, the earliest.
2. **Cohorts.** Still in control means at least one authority is live. Revoked means neither. A live key was live at launch, because a revoked key cannot come back. A revoked key may have been revoked after launch, so the revoked group is slightly flattering to revocation. The live tracker avoids this by reading authority at birth.
3. **The gate.** A pool enters the comparison only if it traded at least $5,000 in its first 24 hours. Most new pools never do.
4. **Sampling.** Every still-in-control pool found is followed. Revoked pools are a random sample of 600 with a fixed seed (20261205). Sampling on authority means the page compares inside each group and says nothing about how common each kind of token is.
5. **Still trading** at hour T means the 24 hours before T carried at least $1,000 of volume. **A collapse** is a close 90% or more below the highest hourly close so far. **Pulled** means a reserve under $100 at the read.
6. **Intervals** are 95% Wilson intervals. The page states a difference only when both groups have at least 20 pools and the intervals do not overlap.

The rules live in `lib/metrics.js` and `lib/config.js` and are covered by `test/`.

![Cohorts](docs/screenshots/3-cohorts.png)

## What the data covers, and for how long

This is the honest record of what has been collected. Nothing in `public/data` is invented, back-dated or filled in.

- **Backfill** (`public/data/study.json`): read on 5 December 2026 at 10:02 AM ET. 3,182 pools on open venues, 2,533 distinct tokens, born 7 to 21 days earlier. 166 tokens had a live authority and all were followed. 600 of 2,367 revoked tokens were sampled at random. 226 pools passed the $5,000 gate (44 still in control, 182 revoked), and 25 of those belong to tokens CoinGecko already lists as coins. The default view leaves those out and compares 22 still-in-control pools with 179 revoked ones. Price and volume for each pool come from CoinGecko's hourly history, so the first 7 days are real, observed data, not an estimate. Pool reserve is known only as of the read.
- **Live tracker** (`public/data/live.json`): started on 5 December 2026 at 9:58 AM ET. It holds only what its own runs saw. It records reserve at each run, so the first 48 hour readings arrive on 7 December and the first 7 day readings on 12 December. Until then the tracker panel shows counts and says that there is not enough for a curve. The run times are listed in the file's `meta.runs`, and the page prints the date collection began.

## What was tested

- `npm test`: unit tests for the authority code, Wilson intervals, quantiles, the gate, trailing volume, alive and retention, drawdown, cohort split, the alive curve, liquidity bands, the same-venue table, the verdict wording, live-tracker maths, the CoinGecko response parsers, mint-account parsing and the OHLCV indexing. Two more check that no em dash or key-shaped string is in the tracked text.
- The megafilter, pool OHLCV, pools multi, token pools and token info endpoints were called live with an Analyst key. The key is in `.env` only. It was never written to the dataset, a log or a commit.
- `getMultipleAccounts` was run against the public Solana RPC for the full universe.
- `/api/token` was run against USDC, a token that keeps both keys.

## Limits

- The pool universe is whatever the CoinGecko megafilter returns. Pools it has dropped from its index cannot appear here. In the backfill, 63% of the revoked pools it returned held under $100 of reserve, so drained pools are kept at least this far out, but the study cannot prove the index is complete.
- Some pools report reserves in the billions of dollars. Their names imitate well-known coins (Aptos, Stellar, Stacks and similar), and the figure comes from a price nobody could trade at. They stay in the data, because the study does not choose its sample after seeing the results. The medians, bands and shares on the page do not move because of them, but an individual reserve figure on the token board should not be taken at face value.
- Association is not cause. A creator who keeps a key may also be less careful, or more committed, and the study cannot tell which.
- Volume can be wash traded, and a pool can look alive with little real demand. A volume line is a proxy for survival, not a measure of it.
- The cohorts are small on the still-in-control side, and the page says so wherever a cohort has fewer than 20 pools.
- The venues differ between the groups. The same-venue table is the fairer comparison, and it is thin where a venue has few pools.
- The public Solana RPC is rate limited. Set `SOLANA_RPC_URL` for large runs.
- Nothing here is financial advice.

## Project layout

```
api/            Vercel function: /api/token
lib/            CoinGecko and Solana calls, the study arithmetic, the headline logic (plain ESM with JSDoc types)
scripts/        backfill.js builds the study, snapshot.js appends to the live tracker
src/            the site (TypeScript, Vite, no UI framework, hand-built SVG charts)
public/data/    study.json and live.json, the datasets the site reads
test/           unit tests
docs/           screenshots and the optional 6 hourly snapshot workflow
```

## License

MIT. Data by [CoinGecko API](https://www.coingecko.com/en/api). Mint accounts read from Solana.
