// Against the real API: npm run live. Premium methods need ORCALAYER_API_KEY; a trade is recorded (and cancelled at once) only with ORCALAYER_LIVE_WRITE=1.
import assert from "node:assert/strict";
import { test } from "node:test";
import { OrcaLayer } from "../dist/index.js";

const W = "0x56687bf447db6ffa42ffe2204a05edaa20f55839", KEY = process.env.ORCALAYER_API_KEY;
for (const [name, ol] of [["no key", new OrcaLayer({ apiKey: null })], ...(KEY ? [["key", new OrcaLayer()]] : [])]) {
  test(`${name}: public methods`, async () => {
    const lb = await ol.leaderboard({ limit: 3 });
    assert.equal(lb.whales.length, 3);
    assert.equal((await ol.walletOverview(W)).profile.address.toLowerCase(), W);
    assert.equal((await ol.walletYear(W)).year, 2026);
    assert.ok(Array.isArray((await ol.walletPositions(W)).positions));
    const m = (await ol.markets({ q: "bitcoin", limit: 3 })).markets[0];
    assert.equal((await ol.market(m.id)).market.id, m.id);
    assert.equal((await ol.market(m.slug)).market.id, m.id);
  });
}
test("Premium methods", { skip: !KEY }, async () => {
  const ol = new OrcaLayer();
  assert.ok((await ol.whaleAlerts({ minutes: 60, limit: 5 })).alerts.length > 0);
  const lv = (await ol.priceLevels({ asset: "BTC", ladder: ["weekly", "monthly"] })).levels;
  assert.ok(lv.length > 5);
  assert.ok((await ol.priceGapHistory(lv.find((x) => x.gap.history_days).market_id, { days: 2 })).points.length > 0);
  const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10), price = lv[0].level / (1 + lv[0].distance_pct / 100);
  const c = (await ol.priceChance({ type: "at_time", level: Math.round(price), deadline: `${day}T17:00:00Z` })).data.chance;
  assert.ok(c > 0.2 && c < 0.8);
  assert.ok((await ol.levelHits({ limit: 5 })).hits.length > 0);
  const bt = await ol.backtestBatch([W, "0x" + "0".repeat(39) + "a"], { includePositions: true, positionsLimit: 3 });
  assert.deepEqual(bt.results.map((r) => r.status), ["ok", "not_found"]);
  const page = await ol.backtest(W, { limit: 3 });
  assert.deepEqual(page.positions, bt.results[0].positions);
  const setup = { asset: "BTC", side: "long", target: Math.round(price * 1.02), stop: Math.round(price * 0.98) };
  const o = (await ol.targetVsStop(setup)).data.calibrated;
  assert.ok(Math.abs(o.target_first + o.stop_first + o.neither - 1) < 1e-3);
  assert.ok(Array.isArray((await ol.myTrades({ limit: 5 })).trades));
  assert.equal(typeof (await ol.tradeStats()).data.overall.trades, "number");
  if (process.env.ORCALAYER_LIVE_WRITE === "1") {
    const t = (await ol.trackTrade(setup)).data;
    assert.equal((await ol.cancelTrade(t.id)).data.status, "cancelled");
  }
});
