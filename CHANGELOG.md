# Changelog

## 0.6.0

- `smartHistory(wallets, { date })` (Premium): on which days up to 500 wallets were on the Smart Money list, day by day since 2026-09-27, and with a date whether each of them was on it that day. For backtests: today's list is made of wallets that have won since.

## 0.5.2

- A refused request says why in the server's words: `OrcaLayer API: Per bet: from $1 (HTTP 400)` instead of "Unexpected OrcaLayer API response" and a piece of JSON. The error classes, `statusCode` and `body` are the same.
- On the server: closed positions include the ones a wallet never redeemed (`unclaimed`), and `pnl_7d` / `pnl_24h_realized` in the wallet overview are the last 7 full UTC days and the last one, up to the new `pnl_day`.

## 0.5.1

- `copyCalculator(address, { hold: true })`: every bet is kept to the settlement, the wallet's sales are not repeated.
- On the server: `minUsd` buys at the moment the wallet's purchases in a market reach the sum, at the price after that purchase. Before 26 December 18:30 UTC it took the price after the first purchase of a bet that grew later, which made such results look better.

## 0.5.0

- `copyCalculator(address, { budget, bet, ... })`: what a budget would have become copying a wallet with a fixed bet, 5 seconds, 1, 5 or 30 minutes behind it, fees included. Without a key for the last 90 days; with a Premium key since 3 June 2026, with the entry price, the price limit and the list of bets.
- A request refused without a key now says that it needs one, and what the server said.

## 0.4.0

- `walletChanges(wallets, { cursor })` (Premium): what up to 500 wallets traded since your last call, in one request. Send back the cursor of the last answer; nothing is skipped and nothing comes twice.

## 0.3.0

- `usage({ recent })`: requests today against the daily limit, 30 days, the errors of the last 7 days with what to do about each. Needs an API key; the call itself is free. The same page for people: https://orcalayer.com/settings/developer

## 0.2.0

- `backtestBatch(addresses, params)` (Premium): up to 50 wallets in one call. A summary over the whole period per wallet, by category too, and what the same stake on every resolved position would have made.
- `backtest(address, params)` (Premium): the resolved positions of one wallet, page by page.

### API correction, 25 December 2026

This package had no method for these two calls before 0.2.0, so this concerns answers requested directly from the API.
Until 25 December the API's `/whale/{address}/backtest` showed some positions on the wrong side, with the result and the sign of the P&L
reversed, mostly positions last traded between October 2024 and May 2026. In `/whale/{address}/history`, `current_pnl` had the wrong sign for
positions the wallet had sold. Both are fixed on the server. If you saved answers from before 17:00 UTC that day, request them again. Which fields
changed: https://orcalayer.com/docs/api#backtest-correction

## 0.1.1

Published from GitHub Actions, so npm shows which commit and workflow built it (provenance). No changes in the code.

## 0.1.0

First release: the same 16 methods as the Python SDK, types generated from the API's OpenAPI document, retries and errors by the same rules.
