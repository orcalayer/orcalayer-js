import { APIError, AuthenticationError, OrcaLayerError, PremiumRequiredError, RateLimitError, ServerError, WalletComputingError } from "./errors.js";
import type {
  BacktestBatchParams, BacktestBatchResponse, BacktestParams, CopyCalculator, CopyCalculatorParams, KeyUsage, UsageParams, WalletChangesParams, WalletChangesResponse, SmartHistoryParams, SmartHistoryResponse, WhaleBacktest,
  LeaderboardParams, LeaderboardResponse, LevelHitsParams, LevelHitsResponse, MarketDetail, MarketSearchResponse, MarketsParams, MyTradesParams, MyTradesResponse, PriceChanceParams,
  PriceChanceResponse, PriceGapHistory, PriceGapHistoryParams, PriceLevelsParams, PriceLevelsResponse, RequestOptions, TargetVsStopParams, TargetVsStopResponse, TrackedTradeResponse,
  TrackTradeParams, TradeStatsResponse, WalletOverview, WalletOverviewParams, WalletPositions, WalletPositionsParams, WalletYear, WalletYearParams, WhaleAlertsParams, WhaleAlertsResponse,
} from "./types.js";
import { VERSION } from "./version.js";

const PUBLIC_PREFIX = "/api/v2";
const PREMIUM_PREFIX = "/api/public/v1";

export interface OrcaLayerOptions {
  /** Premium API key. Default: the ORCALAYER_API_KEY environment variable. null = never send a key. Server side only. */
  apiKey?: string | null;
  /** Default https://orcalayer.com */
  baseUrl?: string;
  /** Limit for one HTTP request, milliseconds. Default 30,000 */
  timeoutMs?: number;
  /** Retry HTTP 429 after the server's Retry-After (default true) */
  retryOnRateLimit?: boolean;
  /** How many times to retry HTTP 429. Default 3 */
  maxRetries?: number;
  /** Limit for one call with all its waiting, milliseconds: a wait that would pass it throws the pending error instead. Default: none */
  maxTotalMs?: number;
  /** Added to the User-Agent header, for example "my-bot/1.2" */
  userAgentSuffix?: string;
  /** Your own fetch */
  fetch?: typeof globalThis.fetch;
  /** A key in browser code is visible to every visitor, so the client refuses it there. true switches the check off. */
  dangerouslyAllowBrowser?: boolean;
}

type Query = Record<string, string | number | boolean | null | undefined>;
interface GetOptions extends RequestOptions { premiumOnly?: boolean; poll?: boolean }

function envKey(): string | undefined {
  try {
    return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.ORCALAYER_API_KEY || undefined;
  } catch {
    return undefined; // Deno without --allow-env
  }
}

/** Seconds to wait: a number or an HTTP date; 60 when the header is missing or unreadable, never under 1. */
export function retryAfterSeconds(raw: string | null, now: number = Date.now()): number {
  const s = (raw ?? "").trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Math.max(1, Number(s));
  const at = s ? Date.parse(s) : NaN;
  return Number.isNaN(at) ? 60 : Math.max(1, (at - now) / 1000);
}

function detail(body: string): string {
  try {
    const j = JSON.parse(body) as { error?: unknown; detail?: unknown } | null;
    // wrong parameters: [{ loc: ["query", "deadline"], msg: "Field required" }]
    if (!j?.error && Array.isArray(j?.detail)) return (j.detail as { loc: unknown[]; msg: string }[]).slice(0, 5).map((e) => `${e.loc.slice(1).join(".")}: ${e.msg}`).join("; ");
    const d = j?.error ?? (typeof j?.detail === "object" && j.detail ? (j.detail as { error?: unknown }).error : j?.detail);
    return typeof d === "string" ? d : "";
  } catch {
    return "";
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const stop = () => { clearTimeout(timer); reject(signal!.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

const seg = (x: string | number) => encodeURIComponent(String(x));

/**
 * Client for the OrcaLayer API. Public methods work without a key; Premium ones need one.
 *
 * ```ts
 * import { OrcaLayer } from "orcalayer";
 * const ol = new OrcaLayer();
 * const { whales } = await ol.leaderboard({ limit: 5 });
 * ```
 */
export class OrcaLayer {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly retryOnRateLimit: boolean;
  readonly maxRetries: number;
  readonly maxTotalMs: number | undefined;
  // private fields: the key never shows up in console.log(client) or JSON.stringify(client)
  readonly #apiKey: string | undefined;
  readonly #fetch: typeof globalThis.fetch;
  readonly #userAgent: string;
  #keyRejected = false;

  constructor(options: OrcaLayerOptions = {}) {
    this.#apiKey = (options.apiKey === undefined ? envKey() : options.apiKey) || undefined;
    if (this.#apiKey && !options.dangerouslyAllowBrowser && typeof (globalThis as { document?: unknown }).document !== "undefined") {
      throw new OrcaLayerError("An API key in browser code is visible to every visitor. Call the OrcaLayer API from your server.");
    }
    this.baseUrl = (options.baseUrl ?? "https://orcalayer.com").replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.retryOnRateLimit = options.retryOnRateLimit ?? true;
    this.maxRetries = options.maxRetries ?? 3;
    this.maxTotalMs = options.maxTotalMs;
    this.#fetch = options.fetch ?? ((...a) => globalThis.fetch(...a));
    this.#userAgent = `orcalayer-js/${VERSION}${options.userAgentSuffix ? ` ${options.userAgentSuffix}` : ""}`;
  }

  // ── HTTP ──────────────────────────────────────────────────────────────

  async #send(method: string, url: string, o: { auth: boolean; body?: unknown; signal?: AbortSignal | undefined; timeoutMs: number }): Promise<{ status: number; retryAfter: number; text: string }> {
    const { signal, timeoutMs } = o;
    signal?.throwIfAborted();
    const headers: Record<string, string> = { Accept: "application/json", "User-Agent": this.#userAgent };
    if (o.auth && this.#apiKey) headers.Authorization = `Bearer ${this.#apiKey}`;
    if (o.body !== undefined) headers["Content-Type"] = "application/json";
    const ctl = new AbortController(), stop = () => ctl.abort(signal!.reason);
    let late = false;
    const timer = setTimeout(() => { late = true; ctl.abort(); }, timeoutMs);
    signal?.addEventListener("abort", stop, { once: true });
    try {
      const r = await this.#fetch(url, { method, headers, signal: ctl.signal, ...(o.body !== undefined ? { body: JSON.stringify(o.body) } : {}) });
      return { status: r.status, retryAfter: retryAfterSeconds(r.headers.get("retry-after")), text: await r.text() };
    } catch (cause) {
      if (signal?.aborted) throw signal.reason;
      throw new OrcaLayerError(late ? `Request to ${url} timed out after ${timeoutMs} ms` : `Request to ${url} failed: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
  }

  #json<T>(status: number, text: string): T {
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new APIError(status, text, "Response body is not valid JSON.");
    }
  }

  async #get<T>(path: string, query: Query, { premiumOnly = false, poll = true, signal, timeoutMs = this.timeoutMs }: GetOptions): Promise<T> {
    if (premiumOnly && !this.#apiKey) throw new PremiumRequiredError(path);
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) qs.set(k, String(v));
    const q = qs.toString(), tail = q ? `?${q}` : "", deadline = this.maxTotalMs === undefined ? Infinity : Date.now() + this.maxTotalMs;
    const wait = async (seconds: number, pending: OrcaLayerError) => {
      if (Date.now() + seconds * 1000 > deadline) throw pending;
      await sleep(seconds * 1000, signal);
    };
    // a key rejected once on a public method is not tried again on public methods; Premium ones still send it
    let auth = !!this.#apiKey && (premiumOnly || !this.#keyRejected), attempt = 0, waited202 = false, retried502 = false;
    for (;;) {
      const { status, retryAfter, text } = await this.#send("GET", `${this.baseUrl}${auth ? PREMIUM_PREFIX : PUBLIC_PREFIX}/${path}${tail}`, { auth, signal, timeoutMs });
      if (status === 202) {
        const pending = new WalletComputingError(retryAfter);
        if (!poll || waited202) throw pending;
        waited202 = true;
        await wait(Math.min(retryAfter, 60), pending);
      } else if (status === 429) {
        const pending = new RateLimitError(retryAfter, detail(text));
        // more than 5 minutes = a daily limit: waiting here is pointless
        if (!this.retryOnRateLimit || attempt >= this.maxRetries || retryAfter > 300) throw pending;
        await wait(Math.min(Math.max(retryAfter, 2 ** attempt), 120), pending);
        attempt++;
      } else if (status === 502 && !retried502) {
        retried502 = true;
        await wait(1, new ServerError(502, text));
      } else if (status === 401 || status === 403) {
        if (premiumOnly || !auth) {
          const needsKey = status === 403 && !this.#apiKey; // free for everyone, this setting of it is not
          throw new AuthenticationError(status, detail(text), premiumOnly || needsKey ? "" : "Note: this endpoint also works without an API key (anonymous access, lower limits).", !needsKey);
        }
        auth = false;
        if (!this.#keyRejected) {
          this.#keyRejected = true;
          console.warn(`orcalayer: API key rejected (HTTP ${status}); using anonymous access with lower limits. Check your key at https://orcalayer.com/settings.`);
        }
      } else if (status >= 500) {
        throw new ServerError(status, text);
      } else if (status >= 400) {
        throw new APIError(status, text, "", detail(text));
      } else {
        return this.#json<T>(status, text);
      }
    }
  }

  /** POST and DELETE: always with the key and never retried, because a write must not run twice */
  async #write<T>(method: "POST" | "DELETE", path: string, body: unknown, { signal, timeoutMs = this.timeoutMs }: RequestOptions): Promise<T> {
    if (!this.#apiKey) throw new PremiumRequiredError(path);
    const { status, retryAfter, text } = await this.#send(method, `${this.baseUrl}${PREMIUM_PREFIX}/${path}`, { auth: true, body, signal, timeoutMs });
    if (status === 429) throw new RateLimitError(retryAfter, detail(text));
    if (status === 401 || status === 403) throw new AuthenticationError(status, detail(text));
    if (status >= 500) throw new ServerError(status, text);
    if (status >= 400) throw new APIError(status, text, "", detail(text));
    return this.#json<T>(status, text);
  }

  // ── public methods: with or without a key ─────────────────────────────

  /** Wallets ranked by P&L, win rate, volume or trades; Smart Money only by default. */
  leaderboard(params: LeaderboardParams = {}): Promise<LeaderboardResponse> {
    const { sort = "pnl", category, filter = "smart", limit = 50, offset = 0, minMarkets, minWr, minPnl, minProfitFactor, maxAvgEntry, maxSportsPct, ...o } = params;
    return this.#get("whales/leaderboard", {
      sort, category, filter, limit, offset, min_markets: minMarkets, min_wr: minWr, min_pnl: minPnl, min_profit_factor: minProfitFactor, max_avg_entry: maxAvgEntry, max_sports_pct: maxSportsPct,
    }, o);
  }

  /** A wallet's profile and trading numbers, by 0x address or OrcaLayer nickname. */
  walletOverview(address: string, params: WalletOverviewParams = {}): Promise<WalletOverview> {
    return this.#get(`wallet/${seg(address)}/overview`, {}, params);
  }

  /**
   * A wallet's 2026 on Polymarket. `realized_pnl_usd` is after fees and null when it cannot be confirmed as complete.
   * The first call for a wallet takes 2-5 s, up to half a minute for very active ones, so one request may take 60 s here.
   */
  walletYear(address: string, params: WalletYearParams = {}): Promise<WalletYear> {
    const { year = 2026, timeoutMs = Math.max(this.timeoutMs, 60_000), ...o } = params;
    return this.#get(`wallet/${seg(address)}/year/${seg(year)}`, {}, { ...o, timeoutMs });
  }

  /** A wallet's open positions, all in one answer. The order is not guaranteed. */
  walletPositions(address: string, params: WalletPositionsParams = {}): Promise<WalletPositions> {
    const { limit = 200, offset = 0, ...o } = params;
    return this.#get(`wallet/${seg(address)}/positions`, { limit, offset }, o);
  }

  /**
   * What a budget would have become copying this wallet: one bet of a fixed size per market, on the first side it bought, out when it sold the same share or at
   * settlement, the taker fee included. Without a key: the last 90 days, 20 new wallets an hour. With a Premium key: since 2026-06-03, and the settings marked
   * Premium. Read `status` first: only "ok" has `result`, `own`, `ways` and `chart`. Past results do not predict the next period.
   */
  copyCalculator(address: string, params: CopyCalculatorParams = {}): Promise<CopyCalculator> {
    const { budget = 1000, bet = 50, since, until, way = "bot", category, capCents = 2, priceMin, priceMax, minUsd, rows, hold, ...o } = params;
    return this.#get(`wallet/${seg(address)}/copy-calculator`, {
      budget, bet, from: since, to: until, way, category: typeof category === "string" ? category : category?.join(","), cap: capCents === 2 ? undefined : capCents,
      price_min: priceMin, price_max: priceMax, min_usd: minUsd, rows: rows || undefined, hold: hold || undefined,
    }, o);
  }

  /** Search or browse markets. */
  markets(params: MarketsParams = {}): Promise<MarketSearchResponse> {
    const { q = "", category, limit = 50, offset = 0, minVolume, minWhales, priceMin, priceMax, ...o } = params;
    return this.#get("markets/search", { q, category, limit, offset, min_volume: minVolume, min_whales: minWhales, price_min: priceMin, price_max: priceMax }, o);
  }

  /** One market: prices, Smart Money on each side and the largest holders. Takes a market id, a Polymarket slug or a 0x condition id. */
  market(market: string, params: RequestOptions = {}): Promise<MarketDetail> {
    return this.#get(`market/${seg(market)}`, {}, params);
  }

  // ── Premium methods: a key is required ────────────────────────────────

  /** Recent trades by Smart Money wallets (Premium). */
  async whaleAlerts(params: WhaleAlertsParams = {}): Promise<WhaleAlertsResponse> {
    const { minutes = 10, wallet, marketId, minUsd = 10, smartOnly = true, limit = 50, category, ...o } = params;
    return this.#get("whale-alerts", { minutes, wallet, market_id: marketId, min_usd: minUsd, smart_only: smartOnly, limit, category }, { ...o, premiumOnly: true });
  }

  /** A wallet's resolved positions, newest first (Premium). `summary` covers the returned page; for whole wallets use {@link backtestBatch}. */
  async backtest(address: string, params: BacktestParams = {}): Promise<WhaleBacktest> {
    const { limit = 500, offset = 0, since, until, slugPrefix, ...o } = params;
    return this.#get(`whale/${seg(address)}/backtest`, { limit, offset, since, until, slug_prefix: slugPrefix }, { ...o, premiumOnly: true });
  }

  /**
   * The backtest of up to 50 wallets in one call (Premium). Per wallet: `summary` over the whole period, by category too, and `copy`, what the same stake on
   * every resolved position would have made, bought at the wallet's average entry price plus `slippageCents` and held until the market resolved.
   * Check `status`: "computing" is a very large wallet, repeat the call after `retry_after_seconds`. Each wallet counts as one request of the daily limit.
   * One call can take half a minute, so it may take 90 s here. Not retried. Past results, not a promise of profit.
   */
  async backtestBatch(addresses: readonly string[], params: BacktestBatchParams = {}): Promise<BacktestBatchResponse> {
    const { since, until, slugPrefix, stakeUsd = 100, slippageCents = 1, includePositions = false, positionsLimit = 100, timeoutMs = Math.max(this.timeoutMs, 90_000), signal } = params;
    return this.#write("POST", "whales/backtest/batch", {
      addresses, since, until, slug_prefix: slugPrefix, stake_usd: stakeUsd, slippage_cents: slippageCents, include_positions: includePositions, positions_limit: positionsLimit,
    }, { signal, timeoutMs });
  }

  /**
   * What up to 500 wallets traded since your last call (Premium), instead of asking for their positions again. Send back `cursor` of the last answer; without it
   * the feed starts from now, or from `since`. `has_more`: ask again at once, otherwise after `next_poll_s` seconds. Nothing is skipped and nothing comes twice.
   * One call is one request of the limits. A cursor older than 24 hours is refused with HTTP 410: read the positions again and start without a cursor.
   */
  async walletChanges(wallets: readonly string[], params: WalletChangesParams = {}): Promise<WalletChangesResponse> {
    const { cursor, since, minUsd, trades, ...o } = params;
    return this.#write("POST", "wallets/changes", { wallets, cursor, since, min_usd: minUsd, trades }, o);
  }

  /**
   * On which days up to 500 wallets were on the Smart Money list, since 2026-09-27 (Premium). For backtests: today's list is made of wallets that have won since,
   * so it should not pick the wallets of a past day. `periods`: the days from and to, both included; `to` null = still on the list. With `date` every wallet also
   * gets `smart_on_date`. `big_changes`: the days when the list was recalculated, not trading. One call is one request of the limits.
   */
  async smartHistory(wallets: readonly string[], params: SmartHistoryParams = {}): Promise<SmartHistoryResponse> {
    const { date, ...o } = params;
    return this.#write("POST", "wallets/smart-history", { wallets, date }, o);
  }

  /**
   * What your account used (needs an API key): requests today against the daily limit and when it starts again, 30 days by day and by address, the errors of
   * the last 7 days with what to do about each. Free: not counted on any limit, up to 60 a minute. Answers also when your plan has ended.
   */
  async usage(params: UsageParams = {}): Promise<KeyUsage> {
    const { recent = 0, ...o } = params;
    return this.#get("key/usage", { recent: recent || undefined }, { ...o, premiumOnly: true });
  }

  /** Every open Bitcoin / Ethereum price level on Polymarket next to the chance implied by options (Premium). */
  async priceLevels(params: PriceLevelsParams = {}): Promise<PriceLevelsResponse> {
    const { asset = "all", ladder, direction, sizeUsd = 1000, day, ...o } = params;
    return this.#get("price-prediction/levels", { asset, ladder: Array.isArray(ladder) ? ladder.join(",") : ladder, direction, size_usd: sizeUsd, day }, { ...o, premiumOnly: true });
  }

  /** Hour by hour: Polymarket, options and the gap for one level, up to 30 days (Premium). */
  async priceGapHistory(marketId: string, params: PriceGapHistoryParams = {}): Promise<PriceGapHistory> {
    const { days = 30, ...o } = params;
    return this.#get(`price-prediction/levels/${seg(marketId)}/gap-history`, { days }, { ...o, premiumOnly: true });
  }

  /** Our own chance for one price question by Kalshi's or Polymarket's settlement rules (Premium). */
  async priceChance(params: PriceChanceParams): Promise<PriceChanceResponse> {
    const { type, deadline, asset = "BTC", rule = "kalshi", signal, timeoutMs, ...q } = params;
    return this.#get("price-prediction/chance", { asset, type, rule, ...q, deadline }, { signal, timeoutMs, premiumOnly: true });
  }

  /** Price levels Binance touched, newest first, 15 days (Premium). */
  async levelHits(params: LevelHitsParams = {}): Promise<LevelHitsResponse> {
    const { asset = "all", since, limit = 100, ...o } = params;
    return this.#get("price-prediction/level-hits", { asset, since, limit }, { ...o, premiumOnly: true });
  }

  /** What comes first within the window: the target, the stop or neither (Premium). Market-implied odds, not advice. */
  async targetVsStop(params: TargetVsStopParams): Promise<TargetVsStopResponse> {
    const { asset, side, target, stop, hours = 3, ...o } = params;
    return this.#get("price-prediction/race", { asset, side, target, stop, hours }, { ...o, premiumOnly: true });
  }

  /** Record a trade now, at the live price, with the market odds of this moment (Premium). Never retried. Can be cancelled for 60 seconds. */
  async trackTrade(params: TrackTradeParams): Promise<TrackedTradeResponse> {
    const { asset, side, target, stop, hours = 3, source = "api", ...o } = params;
    return this.#write("POST", "price-prediction/trades", { asset, side, target, stop, hours, source }, o);
  }

  /** Your tracked trades, newest first (Premium). */
  async myTrades(params: MyTradesParams = {}): Promise<MyTradesResponse> {
    const { status = "all", since, limit = 100, ...o } = params;
    return this.#get("price-prediction/trades", { status, since, limit }, { ...o, premiumOnly: true });
  }

  /** Your closed trades against the odds the market gave at entry (Premium). */
  async tradeStats(params: RequestOptions = {}): Promise<TradeStatsResponse> {
    return this.#get("price-prediction/trades/stats", {}, { ...params, premiumOnly: true });
  }

  /** Cancel a tracked trade within 60 seconds of recording (Premium). Never retried. */
  async cancelTrade(tradeId: number, params: RequestOptions = {}): Promise<TrackedTradeResponse> {
    return this.#write("DELETE", `price-prediction/trades/${seg(tradeId)}`, undefined, params);
  }
}
