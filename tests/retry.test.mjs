// Offline: the same retry and error rules as the Python SDK (tests/test_retry.py), on canned responses.
import assert from "node:assert/strict";
import { test } from "node:test";
import util from "node:util";
import { APIError, AuthenticationError, OrcaLayer, OrcaLayerError, PremiumRequiredError, RateLimitError, ServerError, WalletComputingError } from "../dist/index.js";

const KEY = "sk_orca_TESTONLY";
const res = (status, body = {}, headers = {}) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
/** a client that replays the responses and remembers the requests */
function client(responses, options = {}) {
  const queue = [...responses], calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, method: init.method, auth: init.headers.Authorization, headers: init.headers, body: init.body });
    const r = queue.shift();
    if (!r) throw new Error("no more responses");
    return typeof r === "function" ? r(url, init) : r;
  };
  return { ol: new OrcaLayer({ apiKey: null, fetch, ...options }), calls };
}
const quiet = async (fn) => { const w = console.warn, seen = []; console.warn = (...a) => seen.push(a.join(" ")); try { await fn(seen); } finally { console.warn = w; } };

test("202: one retry, then the data", async () => {
  const { ol, calls } = client([res(202, {}, { "Retry-After": "1" }), res(200, { ok: 1 })]);
  assert.deepEqual(await ol.walletOverview("0xabc"), { ok: 1 });
  assert.equal(calls.length, 2);
});
test("202 twice: WalletComputingError with retryAfter", async () => {
  const { ol } = client([res(202, {}, { "Retry-After": "1" }), res(202, {}, { "Retry-After": "30" })]);
  await assert.rejects(ol.walletOverview("0xabc"), (e) => e instanceof WalletComputingError && e.retryAfter === 30);
});
test("202 with poll: false: at once", async () => {
  const { ol, calls } = client([res(202, {}, { "Retry-After": "30" })]);
  await assert.rejects(ol.walletOverview("0xabc", { poll: false }), WalletComputingError);
  assert.equal(calls.length, 1);
});
test("429 over 300 s is a daily limit: at once", async () => {
  const { ol, calls } = client([res(429, { error: "daily" }, { "Retry-After": "3600" })]);
  await assert.rejects(ol.walletOverview("0xabc"), (e) => e instanceof RateLimitError && e.retryAfter === 3600 && /daily/.test(e.message));
  assert.equal(calls.length, 1);
});
test("429, then ok", async () => {
  const { ol } = client([res(429, {}, { "Retry-After": "1" }), res(200, { ok: true })]);
  assert.deepEqual(await ol.markets({ limit: 1 }), { ok: true });
});
test("429 with an HTTP date", async () => {
  const { ol } = client([res(429, {}, { "Retry-After": new Date(Date.now() + 3_600_000).toUTCString() })]);
  await assert.rejects(ol.markets(), (e) => e instanceof RateLimitError && e.retryAfter > 3500 && e.retryAfter <= 3601);
});
test("429 with a short HTTP date is retried", async () => {
  const { ol } = client([res(429, {}, { "Retry-After": new Date(Date.now() + 1000).toUTCString() }), res(200, { ok: true })]);
  assert.deepEqual(await ol.markets(), { ok: true });
});
test("retryOnRateLimit: false", async () => {
  const { ol, calls } = client([res(429, {}, { "Retry-After": "1" })], { retryOnRateLimit: false });
  await assert.rejects(ol.markets(), RateLimitError);
  assert.equal(calls.length, 1);
});
test("maxRetries is the limit", async () => {
  const { ol, calls } = client([1, 2].map(() => res(429, {}, { "Retry-After": "1" })), { maxRetries: 1 });
  await assert.rejects(ol.markets(), RateLimitError);
  assert.equal(calls.length, 2);
});
test("502: a single retry", async () => {
  const a = client([res(502, "bad gateway"), res(200, { ok: true })]);
  assert.deepEqual(await a.ol.markets(), { ok: true });
  const b = client([res(502, "bad"), res(502, "bad")]);
  await assert.rejects(b.ol.markets(), (e) => e instanceof ServerError && e.statusCode === 502);
});
test("429, then 502, then ok: separate budgets", async () => {
  const { ol } = client([res(429, {}, { "Retry-After": "1" }), res(502, "x"), res(200, { ok: true })], { maxRetries: 1 });
  assert.deepEqual(await ol.markets(), { ok: true });
});
test("503 is not retried", async () => {
  const { ol, calls } = client([res(503, "down")]);
  await assert.rejects(ol.markets(), ServerError);
  assert.equal(calls.length, 1);
});
test("404 keeps the body", async () => {
  const { ol } = client([res(404, { detail: "no such market" })]);
  await assert.rejects(ol.market("nope"), (e) => e instanceof APIError && e.statusCode === 404 && e.body.includes("no such market"));
});
test("the error says what the server said", async () => {
  for (const [status, body, said] of [
    [404, { detail: "unknown city: atlantis" }, "OrcaLayer API: unknown city: atlantis (HTTP 404)"],
    [400, { detail: { error: "Per bet: from $1", code: "bet" } }, "OrcaLayer API: Per bet: from $1 (HTTP 400)"],
    [404, { error: "Endpoint not available in public API", path: "x" }, "OrcaLayer API: Endpoint not available in public API (HTTP 404)"],
    [422, { detail: [{ loc: ["query", "type"], msg: "Field required" }, { loc: ["query", "deadline"], msg: "Field required" }] }, "OrcaLayer API: type: Field required; deadline: Field required (HTTP 422)"],
    [418, { weird: 1 }, 'Unexpected OrcaLayer API response (HTTP 418). Body: {"weird":1}'],
  ]) {
    const { ol } = client([res(status, body)]);
    await assert.rejects(ol.markets(), (e) => e instanceof APIError && e.message === said && e.body.length > 0);
  }
});
test("200 that is not JSON", async () => {
  const { ol } = client([res(200, "<html>")]);
  await assert.rejects(ol.markets(), (e) => e instanceof APIError && /not valid JSON/.test(e.message));
});
test("a rejected key on a public method: once without the key, then stays there", () => quiet(async (warned) => {
  const { ol, calls } = client([res(403, { error: "not premium" }), res(200, { ok: 1 }), res(200, { ok: 2 })], { apiKey: KEY });
  await ol.markets({ limit: 1 });
  await ol.leaderboard({ limit: 1 });
  assert.deepEqual(calls.map((c) => [c.url.includes("/api/public/v1/"), c.auth]), [[true, `Bearer ${KEY}`], [false, undefined], [false, undefined]]);
  assert.equal(warned.length, 1);
  assert.ok(!warned[0].includes(KEY));
}));
test("a rejected key on a Premium method: AuthenticationError", async () => {
  const { ol, calls } = client([res(403, { error: "no premium plan" })], { apiKey: KEY });
  await assert.rejects(ol.whaleAlerts(), (e) => e instanceof AuthenticationError && e.statusCode === 403 && /no premium plan/.test(e.message));
  assert.equal(calls.length, 1);
});
test("401 without a key says so", async () => {
  const { ol } = client([res(401, { error: "x" })]);
  await assert.rejects(ol.markets(), (e) => e instanceof AuthenticationError && /without an API key/.test(e.message));
});
test("a Premium method without a key makes no request", async () => {
  const { ol, calls } = client([]);
  for (const p of [ol.whaleAlerts(), ol.priceLevels(), ol.tradeStats(), ol.trackTrade({ asset: "BTC", side: "long", target: 2, stop: 1 }), ol.cancelTrade(1)]) await assert.rejects(p, PremiumRequiredError);
  assert.equal(calls.length, 0);
});
test("maxTotalMs: a wait past the limit throws the pending error at once", async () => {
  const { ol } = client([res(429, {}, { "Retry-After": "10" })], { maxTotalMs: 1000 }), t = Date.now();
  await assert.rejects(ol.markets(), (e) => e instanceof RateLimitError && e.retryAfter === 10);
  assert.ok(Date.now() - t < 500);
});
test("writes are never repeated", async () => {
  for (const [status, E] of [[502, ServerError], [429, RateLimitError], [401, AuthenticationError], [409, APIError]]) {
    const { ol, calls } = client([res(status, { error: "x" }, { "Retry-After": "1" })], { apiKey: KEY });
    await assert.rejects(ol.trackTrade({ asset: "BTC", side: "long", target: 60000, stop: 40000 }), E);
    assert.equal(calls.length, 1);
  }
  const { ol, calls } = client([() => { throw new TypeError("socket closed"); }], { apiKey: KEY });
  await assert.rejects(ol.cancelTrade(5), OrcaLayerError);
  assert.equal(calls.length, 1);
});
test("what a write sends", async () => {
  const { ol, calls } = client([res(200, { v: 1 }), res(200, { v: 1 })], { apiKey: KEY });
  await ol.trackTrade({ asset: "ETH", side: "short", target: 1500, stop: 1700 });
  await ol.cancelTrade(7);
  assert.deepEqual(JSON.parse(calls[0].body), { asset: "ETH", side: "short", target: 1500, stop: 1700, hours: 3, source: "api" });
  assert.deepEqual(calls.map((c) => [c.method, new URL(c.url).pathname, c.auth]), [["POST", "/api/public/v1/price-prediction/trades", `Bearer ${KEY}`], ["DELETE", "/api/public/v1/price-prediction/trades/7", `Bearer ${KEY}`]]);
  assert.equal(calls[1].body, undefined);
});
test("query names and defaults", async () => {
  const { ol, calls } = client(Array.from({ length: 5 }, () => res(200, {})), { apiKey: KEY });
  await ol.leaderboard({ limit: 5, minWr: 60 });
  await ol.whaleAlerts({ smartOnly: false, marketId: "1" });
  await ol.priceLevels({ ladder: ["weekly", "monthly"], sizeUsd: 500 });
  await ol.priceChance({ type: "before", deadline: "2027-03-31", low: 40000, high: 60000 });
  await ol.walletOverview("some name/x");
  const q = calls.map((c) => Object.fromEntries(new URL(c.url).searchParams));
  assert.deepEqual(q[0], { sort: "pnl", filter: "smart", limit: "5", offset: "0", min_wr: "60" });
  assert.deepEqual(q[1], { minutes: "10", market_id: "1", min_usd: "10", smart_only: "false", limit: "50" });
  assert.deepEqual(q[2], { asset: "all", ladder: "weekly,monthly", size_usd: "500" });
  assert.deepEqual(q[3], { asset: "BTC", type: "before", rule: "kalshi", low: "40000", high: "60000", deadline: "2027-03-31" });
  assert.equal(new URL(calls[4].url).pathname, "/api/public/v1/wallet/some%20name%2Fx/overview");
});
test("AbortSignal stops the request and the waiting", async () => {
  const why = new Error("user left");
  const a = new AbortController(), one = client([(_, init) => new Promise((_ok, no) => init.signal.addEventListener("abort", () => no(init.signal.reason)))]);
  setTimeout(() => a.abort(why), 30);
  await assert.rejects(one.ol.markets({ signal: a.signal }), (e) => e === why);
  const b = new AbortController(), two = client([res(429, {}, { "Retry-After": "60" })]), t = Date.now();
  setTimeout(() => b.abort(why), 30);
  await assert.rejects(two.ol.markets({ signal: b.signal }), (e) => e === why);
  assert.ok(Date.now() - t < 1000);
  await assert.rejects(client([]).ol.markets({ signal: AbortSignal.abort(why) }), (e) => e === why);
});
test("timeout and network errors are OrcaLayerError with a cause", async () => {
  const slow = client([(_, init) => new Promise((_ok, no) => init.signal.addEventListener("abort", () => no(init.signal.reason)))]);
  await assert.rejects(slow.ol.markets({ timeoutMs: 40 }), (e) => e instanceof OrcaLayerError && /timed out after 40 ms/.test(e.message));
  const down = client([() => { throw new TypeError("fetch failed"); }]);
  await assert.rejects(down.ol.markets(), (e) => e instanceof OrcaLayerError && e.cause instanceof TypeError);
});
test("the key: from the environment, null switches it off, never printed", async () => {
  process.env.ORCALAYER_API_KEY = KEY;
  try {
    const { ol, calls } = client([res(200, {})], { apiKey: undefined });
    await ol.tradeStats();
    assert.equal(calls[0].auth, `Bearer ${KEY}`);
    assert.ok(!util.inspect(ol, { showHidden: true, depth: 9 }).includes(KEY) && !JSON.stringify(ol).includes(KEY));
    await assert.rejects(client([], { apiKey: null }).ol.tradeStats(), PremiumRequiredError);
  } finally { delete process.env.ORCALAYER_API_KEY; }
});
test("a key in a browser is refused", () => {
  globalThis.document = {};
  try {
    assert.throws(() => new OrcaLayer({ apiKey: KEY }), /server/);
    new OrcaLayer({ apiKey: null });
    new OrcaLayer({ apiKey: KEY, dangerouslyAllowBrowser: true });
  } finally { delete globalThis.document; }
});
test("one version everywhere", async () => {
  const { readFile } = await import("node:fs/promises"), { VERSION } = await import("../dist/index.js");
  const read = (f) => readFile(new URL(`../${f}`, import.meta.url), "utf8");
  assert.equal(VERSION, JSON.parse(await read("package.json")).version);
  assert.ok((await read("CHANGELOG.md")).includes(`## ${VERSION}\n`));
  const { ol, calls } = client([res(200, {})], { userAgentSuffix: "my-bot/1" });
  await ol.markets();
  assert.equal(calls[0].headers["User-Agent"], `orcalayer-js/${VERSION} my-bot/1`);
});

test("copyCalculator: the API's names, defaults left out, with and without a key", async () => {
  const free = client([res(200, { status: "ok" })]), paid = client([res(200, { status: "ok" })], { apiKey: KEY });
  await free.ol.copyCalculator("0xa");
  await assert.rejects(client([res(403, { detail: { error: "Free covers the last 90 days", code: "pro_dates" } })]).ol.copyCalculator("0xa", { since: "2026-06-03" }),
    (e) => e instanceof AuthenticationError && /needs a Premium API key \(HTTP 403\)\. Server said: Free covers the last 90 days\./.test(e.message));
  await paid.ol.copyCalculator("0xa", { budget: 500, bet: 10, since: "2026-06-03", until: "2026-07-01", way: "hand", category: ["ESPORTS", "SPORTS"], capCents: 5, priceMin: 20, priceMax: 80, minUsd: 100, rows: true, hold: true });
  assert.ok(free.calls[0].url.endsWith("/api/v2/wallet/0xa/copy-calculator?budget=1000&bet=50&way=bot"), free.calls[0].url);
  assert.ok(paid.calls[0].url.includes("/api/public/v1/wallet/0xa/copy-calculator?"), paid.calls[0].url);
  assert.deepEqual(Object.fromEntries(new URL(paid.calls[0].url).searchParams), {
    budget: "500", bet: "10", from: "2026-06-03", to: "2026-07-01", way: "hand", category: "ESPORTS,SPORTS", cap: "5", price_min: "20", price_max: "80", min_usd: "100", rows: "true", hold: "true",
  });
});

test("usage: with the key, without one an error; recent only when asked", async () => {
  const { ol, calls } = client([res(200, { today: {} }), res(200, { today: {} })], { apiKey: KEY });
  await ol.usage();
  await ol.usage({ recent: 20 });
  assert.ok(calls[0].url.endsWith("/api/public/v1/key/usage"), calls[0].url);
  assert.ok(calls[1].url.endsWith("/api/public/v1/key/usage?recent=20"), calls[1].url);
  await assert.rejects(client([]).ol.usage(), PremiumRequiredError);
});

test("walletChanges: the body in the API's names, never retried, 410 for an old cursor", async () => {
  const { ol, calls } = client([res(200, { cursor: "c2" }), res(200, { cursor: "c3" }), res(410, { error: "old", code: "cursor_expired" })], { apiKey: KEY });
  assert.equal((await ol.walletChanges(["0xa"])).cursor, "c2");
  await ol.walletChanges(["0xa", "0xb"], { cursor: "c2", minUsd: 5, trades: false });
  assert.ok(calls[0].url.endsWith("/api/public/v1/wallets/changes"), calls[0].url);
  assert.deepEqual(JSON.parse(calls[0].body), { wallets: ["0xa"] });
  assert.deepEqual(JSON.parse(calls[1].body), { wallets: ["0xa", "0xb"], cursor: "c2", min_usd: 5, trades: false });
  await assert.rejects(ol.walletChanges(["0xa"], { cursor: "c1" }), (e) => e instanceof APIError && e.statusCode === 410);
  await assert.rejects(client([]).ol.walletChanges(["0xa"]), PremiumRequiredError);
});

test("smartHistory: the body, the date only when given, a Premium method", async () => {
  const { ol, calls } = client([res(200, { wallets: [] }), res(200, { wallets: [] }), res(400, { error: "date: a day as YYYY-MM-DD" })], { apiKey: KEY });
  await ol.smartHistory(["0xa"]);
  await ol.smartHistory(["0xa", "0xb"], { date: "2026-11-01" });
  assert.ok(calls[0].url.endsWith("/api/public/v1/wallets/smart-history"), calls[0].url);
  assert.deepEqual(JSON.parse(calls[0].body), { wallets: ["0xa"] });
  assert.deepEqual(JSON.parse(calls[1].body), { wallets: ["0xa", "0xb"], date: "2026-11-01" });
  await assert.rejects(ol.smartHistory(["0xa"], { date: "01.11.2026" }), (e) => e instanceof APIError && e.statusCode === 400);
  await assert.rejects(client([]).ol.smartHistory(["0xa"]), PremiumRequiredError);
});

test("backtestBatch: the body in the API's names, never retried; backtest: a Premium GET", async () => {
  const { ol, calls } = client([res(200, { results: [] }), res(429, { error: "Not enough requests left today for this batch" }, { "Retry-After": "5" }), res(200, { positions: [] })], { apiKey: KEY });
  await ol.backtestBatch(["0xa", "0xb"], { since: "2026-06-01", slugPrefix: "mlb-", stakeUsd: 25, includePositions: true });
  assert.equal(calls[0].method, "POST");
  assert.ok(calls[0].url.endsWith("/api/public/v1/whales/backtest/batch"));
  assert.deepEqual(JSON.parse(calls[0].body), { addresses: ["0xa", "0xb"], since: "2026-06-01", slug_prefix: "mlb-", stake_usd: 25, slippage_cents: 1, include_positions: true, positions_limit: 100 });
  await assert.rejects(ol.backtestBatch(["0xa"]), (e) => e instanceof RateLimitError && e.retryAfter === 5 && /Not enough/.test(e.message));
  assert.equal(calls.length, 2);
  await ol.backtest("0xa", { limit: 10, slugPrefix: "nba-" });
  assert.ok(calls[2].url.endsWith("/api/public/v1/whale/0xa/backtest?limit=10&offset=0&slug_prefix=nba-"), calls[2].url);
  await assert.rejects(client([]).ol.backtestBatch(["0xa"]), PremiumRequiredError);
});
