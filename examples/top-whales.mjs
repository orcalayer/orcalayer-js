// node examples/top-whales.mjs [category]: the best Smart Money wallets of a category, no key needed
import { OrcaLayer } from "orcalayer";

const category = process.argv[2] ?? "Crypto";
const { whales } = await new OrcaLayer().leaderboard({ category, limit: 10 });
console.table(whales.map((w) => ({ name: w.name, "P&L, $": Math.round(w.total_pnl), "win rate, %": w.win_rate, markets: w.resolved_markets })));
