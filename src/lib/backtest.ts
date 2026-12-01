/* "ถ้าทำตามแอป" แบบสมจริง: งบเท่ากัน $1,000 ย้อนหลัง ~6 เดือน เทียบ 3 วิธี
 * 1) ซื้อทีเดียววันแรก  2) ทยอยเดือนละครั้ง (6 ครั้ง)  3) ตามแผนไม้ของแอป: ตั้งซื้อ (limit) 3 ไม้ที่แนวรับ
 *    ทบทวนแผนทุก ~1 เดือนด้วยเงินที่เหลือ · เงินที่ยังไม่ได้ใช้ถือเป็นเงินสด
 * คิดมูลค่า ณ ราคาปิดล่าสุด · ไม่รวมค่าธรรมเนียม/ปันผล */
import type { Candle } from "./types";
import { buildBuyPlan } from "./buy-plan";

export interface MethodResult { returnPct: number; avgCost: number | null; usedPct: number }
export interface BacktestResult { days: number; budget: number; lump: MethodResult; monthly: MethodResult; app: MethodResult & { fills: number } }

const BUDGET = 1000, STEP = 21;

export function backtestSignals(candles: Candle[], days = 126): BacktestResult | null {
  const n = candles.length;
  if (n < days + 140) return null;
  const start = n - days, last = candles[n - 1].close;
  const res = (shares: number, spent: number): MethodResult => ({
    returnPct: ((shares * last + (BUDGET - spent)) / BUDGET - 1) * 100,
    avgCost: shares > 0 ? spent / shares : null,
    usedPct: (spent / BUDGET) * 100,
  });

  // 1) ทีเดียว
  const lump = res(BUDGET / candles[start].close, BUDGET);

  // 2) เดือนละครั้ง
  let mSh = 0, mSp = 0;
  const buys = Math.ceil(days / STEP);
  for (let k = 0; k < buys; k++) { const p = candles[start + k * STEP]?.close; if (p) { mSh += BUDGET / buys / p; mSp += BUDGET / buys; } }
  const monthly = res(mSh, mSp);

  // 3) ตามแผนไม้ของแอป (ตั้งซื้อ limit ที่แนวรับ)
  let aSh = 0, aSp = 0, fills = 0;
  let pending: { price: number; amount: number }[] = [];
  for (let i = start; i < n; i++) {
    if ((i - start) % STEP === 0) {
      pending = [];
      const left = BUDGET - aSp;
      const plan = left > 1 ? buildBuyPlan(left, candles[i].close, candles.slice(0, i + 1)) : null;
      for (const t of plan?.tranches ?? []) {
        if (t.now) { aSh += t.amount / candles[i].close; aSp += t.amount; fills++; }
        else pending.push({ price: t.price, amount: t.amount });
      }
      continue;
    }
    const c = candles[i];
    pending = pending.filter(t => {
      if (c.low > t.price) return true;
      const px = Math.min(t.price, c.open); // เปิดต่ำกว่าราคาตั้ง → ได้ราคาเปิด
      aSh += t.amount / px; aSp += t.amount; fills++;
      return false;
    });
  }
  return { days, budget: BUDGET, lump, monthly, app: { ...res(aSh, aSp), fills } };
}
