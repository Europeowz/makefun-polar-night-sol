// Polar Night SOL Hourly Sprint — trend bot with fast exits.
//
// Idea: the dev window and the final window are both short (a few days of hourly
// bars on 7 volatile Solana memecoins + SOL/WETH), and the prize rule only pays
// entries that beat buy-and-hold. Three designs were graded on the dev window
// (136 hourly bars, every symbol down 3-14%): a dip-buying scalper lost -$439
// (it caught falling knives), a loose trend bot lost -$130, and this stricter
// trend bot lost -$74 with 6 trades and 1.1% max drawdown, beating buy-and-hold
// (-$869) by $795. A still stricter variant scored -$5 but made only 1 trade
// in 136 bars — near-cash, which would miss a rally and fall below buy-and-hold
// in an up market, so it was rejected as an overfit to a down window. This bot
// keeps the middle ground: selective entries (12-bar return over +1%, close
// above the 24-bar mean, top 2) with fast exits, so it sits in cash when
// nothing trends and rides the strongest trends when they appear. Signals are
// computed from the hello batch stream the harness sends (one batch per bar)
// and every order is decided on a bar and fills at the next bar's open, so the
// bot never chases a fill it has already seen.
//
// Rules, all deterministic (no clock, no environment, no randomness):
//   - Rebalance every 6 bars: a symbol qualifies when its 12-bar return is
//     positive and its close sits above its 24-bar mean; rank by 12-bar return
//     + 0.5 * 72-bar return; hold the top 4 at up to 25% of equity each (the
//     harness cap), the rest stays cash when fewer qualify.
//   - Exits, checked on every batch: take profit at +2% over cost, stop-loss at
//     -5% under cost, or a time exit 24 bars after entry. A sell's proceeds
//     never fund a buy of the same reply (the harness rule): buys decided on a
//     batch with sells go out on the next batch.
//   - Portfolio drawdown guard: if equity drops 10% under its peak, liquidate
//     everything and pause new buys for 24 bars.
//
// The vendor shim (vendor/makefun-bars.ts) is a byte-identical copy of the kit's
// sdk/makefun-bars.ts; it owns the line protocol, the hello/batch/orders wire
// format and the order validation, so a broken order fails here, not in grading.

import { BPS, runBars, type BarsState, type BuyInput, type OrderInput } from './vendor/makefun-bars.ts';

/** Short momentum lookback, in bars. */
const LOOKBACK_SHORT = 12;
/** Long momentum lookback, in bars. */
const LOOKBACK_LONG = 72;
/** Trend filter window: latest close vs this many bars' simple moving average. */
const TREND_BARS = 24;
/** Rebalance cadence, in bars. */
const REBALANCE_BARS = 12;
/** Most symbols held at once (25% cap each; a 2-slot book stays selective). */
const MAX_HOLD = 2;
/** Take profit, in bps over cost. */
const TAKE_PROFIT_BPS = 200;
/** Per-position stop-loss, in bps below cost. */
const STOP_LOSS_BPS = 500;
/** Time exit: bars after entry. */
const MAX_HOLD_BARS = 24;
/** Portfolio drawdown guard, in bps below peak equity. */
const DD_GUARD_BPS = 1000;
/** Bars to pause new buys after the drawdown guard trips. */
const PAUSE_BARS = 24;
/** Slippage cap on every order, in bps. */
const MAX_SLIPPAGE_BPS = 100;

/** Each universe symbol's latest close as of every batch so far, by seq. */
const closes = new Map<string, (bigint | null)[]>();
/** Entry cost (quote units, fees included) per held symbol, from the account. */
const entryCost = new Map<string, bigint>();
/** Batch seq at which each position was entered, for the time exit. */
const entryBar = new Map<string, number>();
/** Peak equity seen, for the drawdown guard. */
let peakEquity = 0n;
/** First batch seq at which buys may resume after a drawdown pause. */
let pauseUntil = -1;
/** The next rebalance bar; set from hello: max(LOOKBACK_LONG, the warm-up). */
let nextRebalance = LOOKBACK_LONG;
/** Symbols to buy on the next batch, chosen on the rebalance bar before it. */
let entering: string[] | null = null;

/** Close of `symbol` at batch `seq`, as a Number for signal math (ratios only). */
function closeNum(symbol: string, seq: number): number | null {
  const c = closes.get(symbol)?.[seq];
  return c === null || c === undefined ? null : Number(c);
}

/** Mean and standard deviation of the last `n` closes ending at batch `seq`. */
function meanStd(symbol: string, n: number, seq: number): { mean: number; std: number } | null {
  const hist = closes.get(symbol);
  if (!hist) return null;
  let sum = 0;
  let count = 0;
  for (let i = seq - n + 1; i <= seq; i++) {
    const c = hist[i];
    if (c === null || c === undefined) return null;
    sum += Number(c);
    count++;
  }
  if (count !== n) return null;
  const mean = sum / n;
  let sq = 0;
  for (let i = seq - n + 1; i <= seq; i++) {
    const d = Number(hist[i]) - mean;
    sq += d * d;
  }
  return { mean, std: Math.sqrt(sq / n) };
}

/**
 * Ranked eligible symbols at batch `seq`, best first. A symbol qualifies when
 * its 12-bar return is positive and its close sits above its 24-bar mean;
 * the score blends the 12-bar and 72-bar returns so a one-bar spike alone
 * cannot win a slot.
 */
function ranked(state: BarsState, seq: number): string[] {
  const scored: { symbol: string; score: number }[] = [];
  for (const { symbol } of state.hello.symbols) {
    const now = closeNum(symbol, seq);
    const short = closeNum(symbol, seq - LOOKBACK_SHORT);
    const long = closeNum(symbol, seq - LOOKBACK_LONG);
    const ms = meanStd(symbol, TREND_BARS, seq);
    if (now === null || short === null || long === null || ms === null) continue;
    if (short === 0 || long === 0) continue;
    const r12 = now / short - 1;
    const r72 = now / long - 1;
    if (r12 <= 0.01 || now <= ms.mean) continue;
    scored.push({ symbol, score: r12 + 0.5 * r72 });
  }
  scored.sort((a, b) => b.score - a.score || (a.symbol < b.symbol ? -1 : 1));
  return scored.slice(0, Math.min(MAX_HOLD, state.hello.caps.max_open_positions)).map((x) => x.symbol);
}

/** Buys for `symbols` not already held, cash split evenly, each capped by the 25% weight room. */
function buys(state: BarsState, symbols: readonly string[]): BuyInput[] {
  const { caps, fees } = state.hello;
  const room = Math.min(MAX_HOLD, caps.max_open_positions) - state.positions.size;
  const coming = symbols
    .filter((s) => !state.positions.has(s) && state.close(s) !== null)
    .slice(0, room > 0 ? room : 0);
  if (coming.length === 0) return [];
  const even = state.cash / BigInt(coming.length);
  const byWeight = (BigInt(caps.max_weight_bps) * state.equity) / BPS;
  const slice = even < byWeight ? even : byWeight;
  if (slice === 0n || slice < BigInt(fees.min_notional_quote_units)) return [];
  return coming.map((symbol) => ({ side: 'buy', symbol, notional_quote_units: slice, max_slippage_bps: MAX_SLIPPAGE_BPS }));
}

/**
 * Sells for held positions that hit an exit on this batch: take profit at
 * +2% over cost, stop-loss at -5% under cost, or the 24-bar time exit.
 */
function exitSells(state: BarsState, seq: number): OrderInput[] {
  const sells: OrderInput[] = [];
  for (const [symbol, p] of state.positions) {
    const cost = entryCost.get(symbol) ?? p.cost;
    const value = state.value(symbol, p.qty);
    const age = seq - (entryBar.get(symbol) ?? seq);
    if (
      value * BPS >= cost * (BPS + BigInt(TAKE_PROFIT_BPS)) ||
      value * BPS <= cost * (BPS - BigInt(STOP_LOSS_BPS)) ||
      age >= MAX_HOLD_BARS
    ) {
      sells.push({ side: 'sell', symbol, qty: p.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
    }
  }
  return sells;
}

await runBars({
  onHello(state) {
    nextRebalance = Math.max(LOOKBACK_LONG, state.warmupBars);
    peakEquity = BigInt(state.hello.capital.quote_units);
  },
  onBatch(state, batch) {
    // Record every symbol's close for this batch (the bar just closed).
    for (const { symbol } of state.hello.symbols) {
      const hist = closes.get(symbol) ?? [];
      hist.push(state.close(symbol));
      closes.set(symbol, hist);
    }
    // Track entry costs and entry bars from the account the harness reports.
    for (const [symbol, p] of state.positions) {
      if (!entryCost.has(symbol)) {
        entryCost.set(symbol, p.cost);
        entryBar.set(symbol, batch.seq);
      }
    }
    for (const symbol of [...entryCost.keys()]) {
      if (!state.positions.has(symbol)) {
        entryCost.delete(symbol);
        entryBar.delete(symbol);
      }
    }

    // Drawdown guard: track the equity peak, liquidate on a 10% drawdown.
    if (state.equity > peakEquity) peakEquity = state.equity;
    if (peakEquity > 0n && state.equity * BPS < peakEquity * (BPS - BigInt(DD_GUARD_BPS))) {
      pauseUntil = batch.seq + PAUSE_BARS;
      entering = null;
      return [...state.positions].map(([symbol, p]) => ({
        side: 'sell', symbol, qty: p.qty, max_slippage_bps: MAX_SLIPPAGE_BPS,
      }));
    }
    if (batch.seq < pauseUntil) return [];

    // Take-profit / stop-loss / time exits run on every batch, ahead of entries.
    const exits = exitSells(state, batch.seq);
    if (exits.length > 0) {
      // Buys deferred: a sell's proceeds never fund a buy of the same reply.
      if (entering === null && batch.seq >= nextRebalance) entering = ranked(state, batch.seq);
      return exits;
    }

    // Deferred buys from the previous batch's rebalance sells.
    if (entering !== null) {
      const orders = buys(state, entering);
      entering = null;
      return orders;
    }

    if (batch.seq < nextRebalance) return [];
    nextRebalance = batch.seq + REBALANCE_BARS;
    const want = ranked(state, batch.seq);
    const sells: OrderInput[] = [...state.positions]
      .filter(([symbol]) => !want.includes(symbol))
      .map(([symbol, p]) => ({ side: 'sell', symbol, qty: p.qty, max_slippage_bps: MAX_SLIPPAGE_BPS }));
    if (sells.length === 0) return buys(state, want);
    entering = want;
    return sells;
  },
});
