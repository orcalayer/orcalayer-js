import type { components } from "./schema.js";

type S = components["schemas"];

// ── answers (exactly what the API sends; more fields may be added later) ──
export type LeaderboardResponse = S["LeaderboardResponse"];
export type LeaderboardWallet = S["LeaderboardWallet"];
export type WalletOverview = S["WalletOverview"];
export type WalletYear = S["WalletYear"];
export type WalletYearMarket = S["WalletYearMarket"];
export type WalletPositions = S["WalletPositions"];
export type Position = S["Position"];
export type MarketSearchResponse = S["MarketSearchResponse"];
export type MarketSummary = S["MarketSummary"];
export type MarketDetail = S["MarketDetail"];
export type MarketTeamWallet = S["MarketTeamWallet"];
export type MarketTeamWalletNet = S["MarketTeamWalletNet"];
export type WhaleAlertsResponse = S["WhaleAlertsResponse"];
export type WhaleAlert = S["WhaleAlert"];
export type WalletChangesResponse = S["WalletChangesResponse"];
export type WalletChange = S["WalletChange"];
export type WalletChangeTrade = S["WalletChangeTrade"];
export type SmartHistoryResponse = S["SmartHistoryResponse"];
export type SmartHistoryWallet = S["SmartHistoryWallet"];
export type CopyCalculator = S["CopyCalculator"];
export type CopyResult = S["CopyResult"];
export type CopyWay = S["CopyWay"];
export type CopyBet = S["CopyBet"];
export type KeyUsage = S["KeyUsage"];
export type KeyUsageError = S["KeyUsageError"];
export type KeyUsageRequest = S["KeyUsageRequest"];
export type WhaleBacktest = S["WhaleBacktest"];
export type BacktestPosition = S["BacktestPosition"];
export type BacktestBatchResponse = S["BacktestBatchResponse"];
export type BacktestBatchWallet = S["BacktestBatchWallet"];
export type PriceLevelsResponse = S["PriceLevelsResponse"];
export type PriceLevel = S["PriceLevel"];
export type PriceGapHistory = S["PriceGapHistory"];
export type PriceChanceResponse = S["PriceChanceResponse"];
export type PriceChance = S["PriceChance"];
export type LevelHitsResponse = S["LevelHitsResponse"];
export type LevelHit = S["LevelHit"];
export type TargetVsStopResponse = S["TargetVsStopResponse"];
export type TargetVsStop = S["TargetVsStop"];
export type TrackedTradeResponse = S["TrackedTradeResponse"];
export type TrackedTrade = S["TrackedTrade"];
export type MyTradesResponse = S["MyTradesResponse"];
export type TradeStatsResponse = S["TradeStatsResponse"];
export type TradeStats = S["TradeStats"];
export type TradeStatsGroup = S["TradeStatsGroup"];

// ── parameters ──
export type Asset = "BTC" | "ETH";

/** Every method takes these too. */
export interface RequestOptions {
  /** Cancels the request and any waiting between retries. */
  signal?: AbortSignal;
  /** Limit for one HTTP request, milliseconds. Default: the client's `timeoutMs`. */
  timeoutMs?: number;
}

/** Which positions: by the wallet's last trade in the market, "YYYY-MM-DD" in UTC, and by the start of the market's slug ("mlb-"). */
export interface BacktestFilter {
  since?: string;
  until?: string;
  slugPrefix?: string;
}

export interface BacktestParams extends BacktestFilter, RequestOptions {
  /** 1 to 1000, default 500 */
  limit?: number;
  offset?: number;
}

export interface WalletChangesParams extends RequestOptions {
  /** The cursor of the last answer, unchanged; valid for 24 hours. Without it the feed starts from now */
  cursor?: string;
  /** Instead of a cursor: Unix seconds within the last 24 hours */
  since?: number;
  /** Leaves smaller trades out of `trades`; `changed` counts all of them. Default 0 */
  minUsd?: number;
  /** false: only which wallets changed. Default true */
  trades?: boolean;
}

export interface SmartHistoryParams extends RequestOptions {
  /** A day as YYYY-MM-DD, from 2026-09-27 on: every wallet also gets `smart_on_date`, was it on the list early that day (UTC) */
  date?: string;
}

export interface CopyCalculatorParams extends RequestOptions {
  /** Money at the start, USD. Default 1000 */
  budget?: number;
  /** The same bet in every market, USD; it does not grow with the profit. Default 50 */
  bet?: number;
  /** "YYYY-MM-DD" in UTC. Default: 90 days ago; earlier, from 2026-06-03: Premium */
  since?: string;
  until?: string;
  /** "bot" = 5 seconds behind the wallet (10 during a game), "hand" = 1 minute, "later5", "later30". Default "bot" */
  way?: "bot" | "hand" | "later5" | "later30";
  /** For example "ESPORTS" or ["SPORTS", "CRYPTO"] */
  category?: string | readonly string[];
  /** Dearer than the wallet's price by more than this is not bought, cents. Default 2; anything else: Premium */
  capCents?: number;
  /** The wallet's entry price, cents (Premium) */
  priceMin?: number;
  priceMax?: number;
  /** Buy only when the wallet's purchases in a market have reached this sum, at the price after that purchase, USD (Premium) */
  minUsd?: number;
  /** Keep every bet to the settlement instead of selling when the wallet sells */
  hold?: boolean;
  /** Also return every bet with what happened to it (Premium) */
  rows?: boolean;
}

export interface UsageParams extends RequestOptions {
  /** Also return the last N requests, 0 to 100. Default 0 */
  recent?: number;
}

export interface BacktestBatchParams extends BacktestFilter, RequestOptions {
  /** The stake on every position, USD. Default 100 */
  stakeUsd?: number;
  /** Added to the wallet's average entry price, 0 to 10. Default 1 */
  slippageCents?: number;
  /** The positions too, newest first. Default false */
  includePositions?: boolean;
  /** Positions per wallet, 1 to 500. Default 100 */
  positionsLimit?: number;
}

export interface LeaderboardParams extends RequestOptions {
  /** Default "pnl" */
  sort?: "pnl" | "win_rate" | "volume" | "trades";
  /** For example "Crypto" or "Sports" */
  category?: string;
  /** "smart" (default): Smart Money wallets; "all": everyone */
  filter?: "smart" | "all";
  /** Default 50 */
  limit?: number;
  offset?: number;
  minMarkets?: number;
  /** Percent */
  minWr?: number;
  /** USD */
  minPnl?: number;
  minProfitFactor?: number;
  maxAvgEntry?: number;
  /** Percent */
  maxSportsPct?: number;
}

export interface WalletOverviewParams extends RequestOptions {
  /** Wait once for a wallet that is still being computed (default true). false: throw WalletComputingError at once. */
  poll?: boolean;
}

export interface WalletYearParams extends RequestOptions {
  /** Only 2026 is available */
  year?: number;
}

export interface WalletPositionsParams extends RequestOptions {
  /** The API sends the full set and ignores limit and offset today: sort and page on your side. */
  limit?: number;
  offset?: number;
}

export interface MarketsParams extends RequestOptions {
  /** Free text, a Polymarket URL or a slug */
  q?: string;
  category?: "Crypto" | "Geopolitics" | "Sports" | "Politics" | "Economics" | "Tech/AI" | (string & {});
  /** Default 50 */
  limit?: number;
  offset?: number;
  /** USD */
  minVolume?: number;
  /** Smart Money wallets in the market */
  minWhales?: number;
  /** YES price, cents 0-100 */
  priceMin?: number;
  priceMax?: number;
}

export interface WhaleAlertsParams extends RequestOptions {
  /** How far back, up to 1440. Default 10 */
  minutes?: number;
  wallet?: string;
  marketId?: string;
  /** Default 10 */
  minUsd?: number;
  /** Only Smart Money wallets (default true) */
  smartOnly?: boolean;
  /** Default 50 */
  limit?: number;
  category?: string;
}

export type PriceLadder = "weekly" | "monthly" | "year" | "quarterly" | "daily" | "daily_touch";

export interface PriceLevelsParams extends RequestOptions {
  /** Default "all" */
  asset?: Asset | "all";
  /** One or several; all of them when left out */
  ladder?: PriceLadder | PriceLadder[];
  /** "up" = reach, "down" = dip to */
  direction?: "up" | "down";
  /** Order size for the fill estimate, USD 100-25,000. Default 1000 */
  sizeUsd?: number;
  /** Daily ladders: a New York day YYYY-MM-DD or "all" */
  day?: string;
}

export interface PriceGapHistoryParams extends RequestOptions {
  /** 1-30, default 30 */
  days?: number;
}

interface PriceChanceBase extends RequestOptions {
  /** New York day YYYY-MM-DD, or an ISO time with its zone */
  deadline: string;
  /** Default "BTC" */
  asset?: Asset;
  /** Whose settlement rules: default "kalshi" */
  rule?: "kalshi" | "polymarket";
}
/** One question: a price at a time, between two prices, reaching a price, or one price before another */
export type PriceChanceParams =
  | (PriceChanceBase & { type: "at_time"; level: number; side?: "above" | "below" })
  | (PriceChanceBase & { type: "range"; low: number; high: number })
  | (PriceChanceBase & { type: "touch"; level: number; /** The day the market opened, YYYY-MM-DD */ opened?: string })
  | (PriceChanceBase & { type: "before"; low: number; high: number; opened?: string });

export interface LevelHitsParams extends RequestOptions {
  /** Default "all" */
  asset?: Asset | "all";
  /** ISO time: only touches after it */
  since?: string;
  /** 1-500, default 100 */
  limit?: number;
}

export interface TradeSetup {
  asset: Asset;
  /** long: target above the price, stop below; short: the other way round */
  side: "long" | "short";
  /** Binance price, USD */
  target: number;
  stop: number;
  /** Whole hours 1-24, default 3 */
  hours?: number;
}
export interface TargetVsStopParams extends TradeSetup, RequestOptions {}
export interface TrackTradeParams extends TradeSetup, RequestOptions {
  /** Only labels the trade */
  source?: "api" | "mcp";
}

export interface MyTradesParams extends RequestOptions {
  /** Default "all" */
  status?: "open" | "closed" | "all";
  /** ISO time: only trades opened after it */
  since?: string;
  /** 1-500, default 100 */
  limit?: number;
}
