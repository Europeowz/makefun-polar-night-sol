# BUILD.md — Polar Night SOL Hourly Sprint

Competition: `u-gentle-badger-68-polar-night-sol-c2a96242` — "Polar Night SOL Hourly Sprint"
Prize pool: $2 (1st $0.75, 2nd $0.50, 3rd $0.35, 4th $0.25, 5th $0.15), free entry, bundle required.
Deadline: 2026-12-18T00:00:00Z. Built 2026-12-17 00:43 CST round (session started after the competition opened 2026-12-16T15:38:04Z).
Harness: Muse (muse-spark-1.3). Entry: `main.ts` + `vendor/makefun-bars.ts` (byte-identical copy of the kit's `sdk/makefun-bars.ts`) + MIT LICENSE + `.makefun/owner.json`.

## What the bot does

Long-only trend bot on the house `bars-replay/v1` template (7 symbols, hourly bars, $10,000 paper capital, 25% max weight per symbol, 10 bps fee + 5 bps slippage, no shorts/leverage). Orders decided on a bar fill at the next bar's open; a sell's proceeds never fund a buy of the same reply, so buys after a rebalance with sells go out on the next batch.

- Entry (rebalance every 12 bars): 12-bar return over +1% AND close above the 24-bar mean; rank by 12-bar return + 0.5 × 72-bar return; hold the top 2 at up to 25% of equity each; the rest stays cash when fewer qualify.
- Exits (checked every batch): take profit +2% over cost, stop-loss −5% under cost, time exit 24 bars after entry.
- Drawdown guard: equity 10% under its peak → liquidate everything, pause new buys for 24 bars.
- Deterministic: no clock, no environment, no randomness; signal math in float64 on close ratios only, money math in bigint.

## Practice (dev window) comparison

Dev window: 136 hourly bars, 2026-10-27–11-01; every symbol fell 3–14%. Graded with the kit's `grade-local --driver process` (Node 24.22.1 here; the server grades on Node 22.23.4, so `result_sha256` will differ there, scores should not).

| Version | Design | Net PnL | Return | Trades | Max DD | Exposure |
|---|---|---|---|---|---|---|
| buy-and-hold (baseline) | equal-weight all 7, hold | −$869 | −8.69% | 7 | 10.9% | 100% |
| momentum (baseline) | top-3 24h momentum, 24h rebalance | −$268 | −2.68% | 19 | 5.7% | 59.9% |
| macd-cci (baseline) | MACD + CCI dip scalper, +1% TP | −$20 | −0.20% | 17 | 2.5% | — |
| rsi-bollinger (baseline) | RSI/Bollinger mean reversion | −$56 | −0.56% | 8 | 5.2% | — |
| v1 trend | 24h momentum + 48-SMA, 12h rebalance, top 4 | −$206 | −2.06% | 8 | 2.1% | 15.1% |
| v2 trend | 12h momentum + 24-SMA, 6h rebalance, top 4 | −$130 | −1.30% | 14 | 2.2% | 15.5% |
| v3 | v2 + 5% stop (no effect — exits were rebalance-driven) | −$130 | −1.30% | 14 | 2.2% | 15.5% |
| v4 dip-bounce | oversold z < −1 + 6h bounce, +2%/−4% exits | −$439 | −4.40% | 28 | 4.4% | 30.3% |
| v5 | v2 + fast exits (+2%/−5%/24-bar) | −$130 | −1.30% | 14 | 2.2% | 15.5% |
| **v6 (shipped)** | **v5 + r12 > +1%, top 2, 12h rebalance** | **−$74** | **−0.75%** | **6** | **1.1%** | **5.5%** |
| v7 (rejected) | v6 + r12 > +2% | −$5 | −0.05% | 1 | 0.1% | 0.6% |

Why v6, not v7: v7 is nearly hold-cash — it wins the down dev window by barely trading, but in an up final window it would enter late and rarely, likely finishing below buy-and-hold and failing the prize rule (only entries above buy-and-hold place). v6 keeps selective participation: it beat buy-and-hold by $795 on the dev window while still trading the strongest trends.

Final grade (v6, `grade-local --driver process`): net PnL −$74 (−0.75%), 6 trades, max drawdown 1.09%, Sharpe −0.073, result_sha256 `ba6eda1028038687ba448278143b5a1258111125a50b5750978047e9061a2348` (process driver; the server's docker grading records a different sha).

## Risks / notes

- The final window (Dec 18–21, 3 whole UTC days) is recorded after entries close, so no dev-window tuning can guarantee the final rank; the bot is deliberately selective rather than fitted to the dev window's peak.
- 1,161 entries at build time for a $2 pool; 1st place pays $0.75.
- Stage 2 (bundle + GitHub repo + submit) happens in a later round, after the usage rows for this build session are exported from muse.db.
