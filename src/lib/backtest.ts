/* "ถ้าทำตามแอป": ย้อนหลัง ~6 เดือน ซื้อ $100 ทุกวันที่สัญญาณเทคนิคเป็น "ซื้อ/ซื้อแรง" (ป้ายเดียวกับหน้าภาพรวม)
 * เทียบกับซื้อ $100 ทุกวันทำการ (ไม่ดูอะไร) · คิดมูลค่า ณ ราคาปิดล่าสุด · ไม่รวมค่าธรรมเนียม/ปันผล */
import type { Candle } from "./types";
import { technicalRating } from "./indicators";

export interface BacktestResult {
  days: number;
  signalDays: number;
  app: { invested: number; value: number; returnPct: number } | null;
  every: { invested: number; value: number; returnPct: number };
  /** สัญญาณ "ขาย/ขายแรง" ช่วยหลบราคาลงได้กี่ % (ราคาเฉลี่ย 20 วันหลังสัญญาณขาย เทียบวันที่ขึ้นสัญญาณ) */
  avoidPct: number | null;
}

export function backtestSignals(candles: Candle[], days = 126): BacktestResult | null {
  const n = candles.length;
  if (n < days + 220) return null;
  const last = candles[n - 1].close;
  let appBuy = 0, appShares = 0, everyBuy = 0, everyShares = 0, signalDays = 0;
  const sellMoves: number[] = [];
  for (let i = n - days; i < n; i++) {
    const r = technicalRating(candles.slice(Math.max(0, i - 400), i + 1));
    const p = candles[i].close;
    if (!r || !(p > 0)) continue;
    everyBuy += 100; everyShares += 100 / p;
    if (r.kind === "buy" || r.kind === "strong-buy") { appBuy += 100; appShares += 100 / p; signalDays++; }
    else if ((r.kind === "sell" || r.kind === "strong-sell") && i + 20 < n) {
      const fwd = candles.slice(i + 1, i + 21).reduce((s, c) => s + c.close, 0) / 20;
      sellMoves.push((fwd / p - 1) * 100);
    }
  }
  if (!everyBuy) return null;
  const pct = (inv: number, sh: number) => ((sh * last) / inv - 1) * 100;
  return {
    days, signalDays,
    app: appBuy ? { invested: appBuy, value: appShares * last, returnPct: pct(appBuy, appShares) } : null,
    every: { invested: everyBuy, value: everyShares * last, returnPct: pct(everyBuy, everyShares) },
    avoidPct: sellMoves.length >= 5 ? -(sellMoves.reduce((a, b) => a + b, 0) / sellMoves.length) : null,
  };
}
