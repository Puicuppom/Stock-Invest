/* หน้าวิเคราะห์ส่งราคาย้อนหลังแค่ 3 ปี (756 วัน) แทน 10 ปี → ผลทุกการ์ดต้องเหมือนเดิม */
import { describe, expect, it } from "vitest";
import type { Candle, StockData } from "@/lib/types";
import { backtestSignals } from "@/lib/backtest";
import { dcaTiming } from "@/lib/dca-timing";
import { stageNow } from "@/lib/stage";
import { buildBuyPlan } from "@/lib/buy-plan";
import { analyzeTrend } from "@/lib/trend";

import { atrSeries, technicalRating } from "@/lib/indicators";

const FULL_BARS = 756;
// ราคาจำลอง 10 ปี (สุ่มแบบกำหนดผลได้ · มีขาขึ้น/ลง/แกว่ง)
function makeCandles(n = 2512, seed = 7): Candle[] {
  let s = seed, p = 100;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const out: Candle[] = [];
  const d0 = Date.UTC(2016, 0, 4);
  for (let i = 0, day = 0; out.length < n; day++) {
    const t = new Date(d0 + day * 86400_000);
    if (t.getUTCDay() === 0 || t.getUTCDay() === 6) continue;
    const drift = Math.sin(i / 180) * 0.0015;
    const o = p, c = Math.max(1, p * (1 + drift + (rnd() - 0.5) * 0.04));
    out.push({ date: t.toISOString().slice(0, 10), open: o, high: Math.max(o, c) * (1 + rnd() * 0.01), low: Math.min(o, c) * (1 - rnd() * 0.01), close: c, volume: 1e6 } as Candle);
    p = c; i++;
  }
  return out;
}
const data = (candles: Candle[]) => ({ symbol: "TEST", resolvedSymbol: "TEST", market: "US", assetKind: "stock", candles, lastClose: candles.at(-1)!.close, marketState: "CLOSED" } as unknown as StockData);

describe("ตัดราคาย้อนหลังเหลือ 3 ปี: ผลการ์ดเท่าเดิม", () => {
  for (const seed of [7, 42, 2024]) {
    const full = makeCandles(2512, seed), cut = full.slice(-FULL_BARS);
    it(`ชุดสุ่ม ${seed}`, () => {
      expect(backtestSignals(cut)).toEqual(backtestSignals(full));
      expect(dcaTiming(cut)).toEqual(dcaTiming(full));
      expect(stageNow(cut)).toEqual(stageNow(full));
      const p = full.at(-1)!.close;
      const a = buildBuyPlan(1000, p, cut)!, b = buildBuyPlan(1000, p, full)!;
      a.tranches.forEach((t, i) => expect(t.price).toBeCloseTo(b.tranches[i].price, 6));
      expect(atrSeries(cut).at(-1)!).toBeCloseTo(atrSeries(full).at(-1)!, 6);
      expect(analyzeTrend(data(cut))?.kind).toBe(analyzeTrend(data(full))?.kind);
      expect(technicalRating(cut)?.score).toBeCloseTo(technicalRating(full)?.score ?? 0, 6);
    });
  }
});
