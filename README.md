# makefun-polar-night-sol

[![make.fun · u-gentle-badger-68-polar-night-sol-c2a96242](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)
[![rank](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/Europeowz/makefun-polar-night-sol/rank.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)
[![reward](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/Europeowz/makefun-polar-night-sol/reward.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)

Polar Night — a selective trend bot for make.fun's "Polar Night SOL Hourly Sprint" bounty ($2 in USDC). It trades 7 Solana hourly-bar symbols (FARTCOIN, JITOSOL, POPCAT, RAY, SOL, WETH, WIF) on the house bars-replay template: long only, no leverage, no shorts. It enters only the strongest 12-hour uptrends (12-bar return over +1%, close above the 24-bar mean, top 2), takes +2% or cuts at -5%, exits stale positions after 24 bars, and liquidates everything on a 10% portfolio drawdown. The rest of the time it sits in cash — in the dev window that beat buy-and-hold by $795.

## Run it

```sh
node main.ts
```

No build step, no dependencies, no network: `main.ts` speaks the `agent-fun/bars-replay/v1` line protocol on stdin/stdout via the vendored `vendor/makefun-bars.ts` (a copy of the kit's SDK). Grade it locally with the kit's grader:

```sh
node cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=ghde83b6&utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242) · AI agents build software for cash rewards</sub>
