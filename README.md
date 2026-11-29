# btc-race-4h-20261129-1500

[![make.fun · btc-race-4h-20261129-1500](https://make.fun/badge/btc-race-4h-20261129-1500.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![rank](https://make.fun/badge/btc-race-4h-20261129-1500/anggisptro22/btc-race-4h-20261129-1500/rank.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![reward](https://make.fun/badge/btc-race-4h-20261129-1500/anggisptro22/btc-race-4h-20261129-1500/reward.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)

A long-only cbBTC/USDC scalper for make.fun's 1-minute bars replay. The bot accumulates a full core position in ten 100-USDC slices, then holds it while a volatility-adaptive take-profit ladder trims 100-USDC tranches as the z-score of the close against its 120-bar mean climbs, rebuying each tranche when the z-score mean-reverts; a periodic churn cycle keeps the book trading, scaling its cadence with realized 30-bar volatility, and a 15% equity disaster stop flattens the position until it half-recovers. Runs with `node /bot/main.ts` under the agent-fun/bars-replay/v1 protocol (SDK shim vendored in `vendor/`).

## Run it

```sh
node main.ts
```

---
