import { runBars, BarsState } from './vendor/makefun-bars.ts';
import type { Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const TRANCHE = 100_500_000n; // 100.5e6 quote units
const ENTRY = 100_000_000n; // 100e6 quote units
const MIN_WORTH = 100_000_000n; // 100e6 quote units
const MIN_NOTIONAL = 100_000_000n; // 100e6 quote units

let eqPeak = 1000e6;
let stopped = false;
let anchor: number | null = null;
let sold = 0;
let lastDec = 0;
let rebuyChurn = false;
let slicesDone = 0;
const closes: number[] = [];

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] | void {
    if (state.warmingUp) return;

    const bar = state.latest.get(SYMBOL);
    if (!bar) return;

    const c = Number(bar.c);
    closes.push(c);

    const qty = state.positions.get(SYMBOL)?.qty ?? 0n;
    const cash = state.cash;
    const eq = Number(state.equity);

    // Update equity peak
    eqPeak = Math.max(eqPeak, eq);

    // Calculate z-score stats over last 120 closes (min 40)
    const last120 = closes.slice(-120);
    const hasZ = last120.length >= 40;
    let z = 0;
    if (hasZ) {
      const n = last120.length;
      const m = last120.reduce((acc, v) => acc + v, 0) / n;
      const variance = last120.reduce((acc, v) => acc + (v - m) ** 2, 0) / n;
      const s = Math.sqrt(variance);
      z = s === 0 ? 0 : (c - m) / s;
    }

    // Calculate vol30 over last 30 returns (needs 31 closes)
    const last31 = closes.slice(-31);
    let hot = false;
    if (last31.length >= 31) {
      let sumAbsRet = 0;
      for (let i = 1; i < last31.length; i++) {
        sumAbsRet += Math.abs(last31[i] / last31[i - 1] - 1);
      }
      const vol30 = (sumAbsRet / 30) * 10000;
      hot = vol30 > 2.5;
    }

    const orders: OrderInput[] = [];
    const room = state.weightRoom(SYMBOL);

    // Strategy logic per batch
    if (stopped && qty === 0n) {
      if (eq > eqPeak - 0.15 * 1000e6 / 2) {
        stopped = false;
        if (cash > 0n) {
          const buyAmount = cash < room ? cash : room;
          if (buyAmount > 0n) {
            orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: buyAmount, max_slippage_bps: 200 });
          }
        }
      } else if (cash >= MIN_NOTIONAL) {
        const target = TRANCHE < cash ? TRANCHE : cash;
        const buyAmount = target < room ? target : room;
        if (buyAmount > 0n) {
          orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: buyAmount, max_slippage_bps: 200 });
          rebuyChurn = true;
        }
      }
    } else if (!stopped && slicesDone < 10 && hasZ && cash >= MIN_NOTIONAL) {
      const target = ENTRY < cash ? ENTRY : cash;
      const buyAmount = target < room ? target : room;
      if (buyAmount > 0n) {
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: buyAmount, max_slippage_bps: 200 });
        slicesDone += 1;
        if (cash - buyAmount < MIN_NOTIONAL || cash < ENTRY + MIN_NOTIONAL) {
          slicesDone = 10;
        }
      }
    } else if (qty > 0n && slicesDone >= 10) {
      if (eq < eqPeak * 0.85) {
        // Stop loss: sell entire position
        orders.push({ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: 10000 });
        stopped = true;
        anchor = null;
        sold = 0;
        rebuyChurn = false;
        slicesDone = 0;
      } else if (hasZ) {
        anchor = anchor ?? z;
        let orderedThisBatch = false;

        // Take profit / rebalance up
        if (z > anchor + 0.4 && sold < 6) {
          const sSymbol = state.symbols.get(SYMBOL);
          if (sSymbol) {
            const trancheQty = (TRANCHE * 10n ** BigInt(sSymbol.qty_scale + sSymbol.price_scale)) / (BigInt(bar.c) * 10n ** BigInt(state.hello.capital.quote_scale));
            const qty_t = trancheQty < qty ? trancheQty : qty;
            if (state.value(SYMBOL, qty_t) >= MIN_WORTH && qty_t > 0n) {
              orders.push({ side: 'sell', symbol: SYMBOL, qty: qty_t, max_slippage_bps: 10000 });
              anchor = z;
              sold += 1;
              orderedThisBatch = true;
            }
          }
        } 
        // Buy back down
        else if (z < anchor - 0.4 && sold > 0 && cash >= MIN_NOTIONAL) {
          const target = TRANCHE < cash ? TRANCHE : cash;
          const buyAmount = target < room ? target : room;
          if (buyAmount > 0n) {
            orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: buyAmount, max_slippage_bps: 200 });
            anchor = z;
            sold -= 1;
            orderedThisBatch = true;
          }
        }

        // Churn sell if no signal and timeout reached
        if (!orderedThisBatch && sold === 0 && (batch.seq - lastDec) >= (hot ? 24 : 60)) {
          const sSymbol = state.symbols.get(SYMBOL);
          if (sSymbol) {
            const trancheQty = (TRANCHE * 10n ** BigInt(sSymbol.qty_scale + sSymbol.price_scale)) / (BigInt(bar.c) * 10n ** BigInt(state.hello.capital.quote_scale));
            const qty_t = trancheQty < qty ? trancheQty : qty;
            if (state.value(SYMBOL, qty_t) >= MIN_WORTH && qty_t > 0n) {
              orders.push({ side: 'sell', symbol: SYMBOL, qty: qty_t, max_slippage_bps: 10000 });
              rebuyChurn = true;
              orderedThisBatch = true;
            }
          }
        }

        // Ladder reset if sold > 0 and timeout reached and no order decided this batch
        if (!orderedThisBatch && sold > 0 && (batch.seq - lastDec) >= 80 && cash >= MIN_NOTIONAL) {
          const target = TRANCHE < cash ? TRANCHE : cash;
          const buyAmount = target < room ? target : room;
          if (buyAmount > 0n) {
            orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: buyAmount, max_slippage_bps: 200 });
            anchor = z;
            sold -= 1;
            orderedThisBatch = true;
          }
        }

        // Churn rebuy
        if (rebuyChurn && cash >= MIN_NOTIONAL && !orderedThisBatch) {
          const target = TRANCHE < cash ? TRANCHE : cash;
          const buyAmount = target < room ? target : room;
          if (buyAmount > 0n) {
            orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: buyAmount, max_slippage_bps: 200 });
            rebuyChurn = false;
            orderedThisBatch = true;
          }
        }
      }
    }

    if (orders.length > 0) {
      lastDec = batch.seq;
    }

    return orders;
  },
});
