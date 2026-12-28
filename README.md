# orcalayer

[![CI](https://github.com/orcalayer/orcalayer-js/actions/workflows/ci.yml/badge.svg)](https://github.com/orcalayer/orcalayer-js/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/orcalayer)](https://www.npmjs.com/package/orcalayer)

TypeScript client for the [OrcaLayer](https://orcalayer.com) Polymarket smart money and whale analytics API: wallet P&L and win rate, open positions, the Smart Money leaderboard, market search and whale alerts.

OrcaLayer is an analytics layer on top of Polymarket's free Data API. The official API returns raw trades, positions and P&L; OrcaLayer returns what you would otherwise compute from them: win rate per resolved market, Smart Money, farmer and bot flags, Smart Money consensus on each market, and whale alerts.

## Install

```
npm install orcalayer
```

Node 20+, Bun, Deno and Cloudflare Workers. ESM and CommonJS, types included, no dependencies.

## Quickstart

No API key is needed for the public methods:

```ts
import { OrcaLayer } from "orcalayer";

const ol = new OrcaLayer();
const { whales } = await ol.leaderboard({ limit: 5 });
for (const w of whales) console.log(w.name, w.total_pnl, w.win_rate);
```

CommonJS:

```js
const { OrcaLayer } = require("orcalayer");
```

## API key

Premium methods need a key ([get one here](https://orcalayer.com/pricing)). The client reads it from the `ORCALAYER_API_KEY` environment variable, or takes it as an option:

```ts
const ol = new OrcaLayer({ apiKey: process.env.MY_KEY });
const { alerts } = await ol.whaleAlerts({ minutes: 30, minUsd: 1000 });
```

**Keep the key on your server.** In browser code every visitor can read it, so the client throws an error when it finds a key there. Do not commit it either.

On Cloudflare Workers pass it from the bindings: `new OrcaLayer({ apiKey: env.ORCALAYER_API_KEY })`. In Deno the environment needs `--allow-env`. `apiKey: null` never sends a key.

## Methods

| Method | What it returns | Access |
|---|---|---|
| `leaderboard({ sort, category, limit, ... })` | Wallets ranked by P&L, win rate, volume or trades | Public |
| `walletOverview(address)` | A wallet's profile and trading numbers, by 0x address or nickname | Public |
| `walletYear(address)` | A wallet's 2026: P&L after fees, volume, markets won, best and worst market | Public |
| `walletPositions(address)` | Open positions, all in one answer | Public |
| `markets({ q, category, minVolume, ... })` | Market search by text, slug or Polymarket URL | Public |
| `market(id)` | One market: prices, Smart Money on each side, the largest holders | Public |
| `copyCalculator(address, { budget, bet, ... })` | What a budget would have become copying a wallet with a fixed bet, fees included: the last 90 days; with a Premium key since June 2026, with every bet | Public |
| `whaleAlerts({ minutes, minUsd, ... })` | Recent trades by Smart Money wallets | Premium |
| `walletChanges(wallets, { cursor })` | What up to 500 wallets traded since your last call, in one request | Premium |
| `smartHistory(wallets, { date })` | On which days up to 500 wallets were on the Smart Money list, since September 2026: for backtests | Premium |
| `backtestBatch(addresses, { stakeUsd, ... })` | Resolved positions of up to 50 wallets in one call: totals by category and the result of copying them at an equal stake | Premium |
| `backtest(address, { since, until, ... })` | One wallet's resolved positions, page by page | Premium |
| `usage({ recent })` | Your API usage today against the limit, 30 days, errors with what to do | Any API key |
| `priceLevels({ asset, ladder, direction, sizeUsd, day })` | Bitcoin / Ethereum price levels: Polymarket next to options, the usual gap, the fill at your size | Premium |
| `priceGapHistory(marketId, { days })` | Polymarket, options and the gap hour by hour, 30 days | Premium |
| `priceChance({ type, deadline, asset, ... })` | Our own chance for one price question by Kalshi's or Polymarket's rules | Premium |
| `levelHits({ asset, since, limit })` | Levels Binance touched and how Polymarket resolved them | Premium |
| `targetVsStop({ asset, side, target, stop, hours })` | The chance that the target, the stop or neither is hit first within 1-24 hours | Premium |
| `trackTrade({ asset, side, target, stop, hours })` | Records a trade at the live price with the market odds of that moment | Premium |
| `myTrades({ status, since, limit })`, `tradeStats()`, `cancelTrade(id)` | Your tracked trades, how they did against the odds, cancel within 60 seconds | Premium |

Answers are the API's JSON, unchanged, with types generated from its [OpenAPI document](https://orcalayer.com/api/openapi.json). `null` in a field means "not known": do not show it as zero. All types are exported, for example `import type { WalletOverview } from "orcalayer"`. Field reference: [orcalayer.com/docs](https://orcalayer.com/docs).

Every method also takes `signal` (an `AbortSignal`) and `timeoutMs`:

```ts
const year = await ol.walletYear("0x56687bf447db6ffa42ffe2204a05edaa20f55839", { signal: AbortSignal.timeout(90_000) });
console.log(year.realized_pnl_usd ?? "not confirmed", year.volume_usd);
```

## Limits and retries

Without a key: 200 requests a minute per IP, and 300 wallet requests a day. With a Premium key: 600 a minute.

- **429**: waits as long as `Retry-After` says and tries again, up to 3 times. A wait of more than 5 minutes means a daily limit, so `RateLimitError` is thrown at once.
- **202**: the wallet is still being computed. One retry, then `WalletComputingError`.
- **502**: one retry.
- **A rejected key on a public method** does not fail the call: the client repeats it without the key and prints one warning.
- **`trackTrade` and `cancelTrade` are never repeated.**

| Option | Default | |
|---|---|---|
| `timeoutMs` | 30000 | Limit for one request (60000 for `walletYear`, 90000 for `backtestBatch`) |
| `maxTotalMs` | none | Limit for one call with its waiting: a wait that would pass it throws instead |
| `maxRetries` | 3 | Retries on 429 |
| `retryOnRateLimit` | true | `false` throws `RateLimitError` at once |
| `userAgentSuffix` | none | For example `"my-bot/1.2"` |
| `fetch` | built in | Your own implementation |

## Errors

All of them extend `OrcaLayerError`:

```ts
import { OrcaLayer, OrcaLayerError, RateLimitError } from "orcalayer";

try {
  await new OrcaLayer().walletOverview("0x...");
} catch (e) {
  if (e instanceof RateLimitError) console.log(`try again in ${e.retryAfter} s`);
  else if (e instanceof OrcaLayerError) console.log(e.message);
  else throw e;
}
```

| Error | When |
|---|---|
| `PremiumRequiredError` | A Premium method without a key; no request is made |
| `AuthenticationError` | The key was rejected (401 / 403) |
| `RateLimitError` | 429 after the retries, or a daily limit; `retryAfter` in seconds |
| `WalletComputingError` | The wallet is still being computed; `retryAfter` in seconds |
| `APIError` | Another 4xx, or a body that is not JSON; `statusCode`, `body` |
| `ServerError` | 5xx |
| `OrcaLayerError` | No connection or a timeout; see `cause` |

An aborted `signal` rejects with the signal's own reason.

## Also

- Python: [`pip install orcalayer`](https://github.com/orcalayer/orcalayer-python)
- MCP server for Claude, Codex, Cursor and VS Code: [orcalayer.com/docs/mcp](https://orcalayer.com/docs/mcp)
- [polymarket-copy-bot](https://github.com/orcalayer/polymarket-copy-bot): follows one wallet live, on paper only

## License

MIT. Data is for information only and is not financial advice.
