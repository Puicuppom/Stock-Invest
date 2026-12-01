/* แผนซื้อเป็นไม้: แบ่งงบเป็น 3 ไม้ ตั้งซื้อที่แนวรับ 3 ระดับ (ทยอยซื้อถูกลงเรื่อย ๆ แทนซื้อทีเดียว)
 * ไม้ 1 40% · ไม้ 2 30% · ไม้ 3 30% — ใช้ได้ทั้งหน้าหุ้น การ์ดวันนี้ และจำลองย้อนหลัง
 * เป็นเครื่องคิดเลขตามกฎ ไม่ใช่คำแนะนำการลงทุน */
import type { Candle, PriceZone } from "./types";
import { clusterZones, findSwingPoints, topZones } from "./swing";
import { atrSeries } from "./indicators";

export const SPLIT = [0.4, 0.3, 0.3];
const LOOKBACK = 126; // เท่ากับที่เซิร์ฟเวอร์ใช้หาแนวรับ/ต้าน

export interface Tranche { n: number; price: number; amount: number; shares: number; now: boolean; why: string }
export interface BuyPlan { budget: number; tranches: Tranche[]; avgPrice: number; belowNowPct: number }

/** แนวรับจากแท่งเทียน (สูตรเดียวกับเซิร์ฟเวอร์) */
export function supportZones(candles: Candle[]): PriceZone[] {
  const c = candles.slice(-LOOKBACK);
  if (c.length < 20) return [];
  const last = c[c.length - 1].close;
  return topZones(clusterZones(findSwingPoints(c, 5)), last, 4).filter(z => z.type === "support");
}

/** ราคาตั้งซื้อ 3 ไม้: ถ้าใกล้แนวรับอยู่แล้ว (≤2%) ไม้แรกซื้อได้เลย · ใช้แนวรับที่ไม่ลึกเกิน 25%
 *  ระยะห่างแต่ละไม้ = ความผันผวนรายวัน (ATR) แต่ไม่น้อยกว่า 3% และไม่เกิน 7% ของราคา (หุ้นผันผวนสูงจะไม่ลึกเกินจริง)
 *  (สูตรเดียวกับ public/rebalance-app/app.js › trancheLevels) */
export const MAX_DEPTH = 0.25;
export function trancheLevels(price: number, supports: PriceZone[] | number[], atr: number | null): { price: number; now: boolean; why: string }[] {
  const floor = price * (1 - MAX_DEPTH);
  const sup = (supports as (PriceZone | number)[]).map(z => (typeof z === "number" ? z : z.price))
    .filter(p => p < price * 1.02 && p >= floor).sort((a, b) => b - a);
  const step = Math.min(price * 0.07, Math.max(price * 0.03, atr && atr > 0 ? atr : price * 0.04));
  const out: { price: number; now: boolean; why: string }[] = [];
  if (sup[0] != null && price <= sup[0] * 1.02) out.push({ price, now: true, why: "ใกล้แนวรับแล้ว ซื้อได้เลย" });
  let n = 0;
  for (const s of sup) {
    if (out.length >= 3) break;
    if (s >= price || out.some(o => Math.abs(o.price - s) / s < 0.025)) continue;
    out.push({ price: s, now: false, why: `แนวรับ ${++n}` });
  }
  while (out.length < 3) {
    // ไม้ที่เหลือแบ่งระยะเท่า ๆ กัน ไม่ให้ลึกเกินเพดาน 25%
    const base = out.length ? out[out.length - 1].price : price;
    const st = Math.max(price * 0.01, Math.min(step, (base - floor) / (3 - out.length)));
    out.push({ price: base - st, now: false, why: `ต่ำลงอีก ${((st / price) * 100).toFixed(0)}% (ตามความผันผวน)` });
  }
  return out.slice(0, 3);
}

export function buildBuyPlan(budget: number, price: number, candles: Candle[]): BuyPlan | null {
  if (!(budget > 0) || !(price > 0) || candles.length < 30) return null;
  const atr = atrSeries(candles).at(-1) ?? null;
  const lv = trancheLevels(price, supportZones(candles), atr != null && Number.isFinite(atr) ? atr : null);
  const tranches = lv.map((l, i) => {
    const amount = budget * SPLIT[i];
    return { n: i + 1, price: l.price, amount, shares: amount / l.price, now: l.now, why: l.why };
  });
  const shares = tranches.reduce((s, t) => s + t.shares, 0);
  const avgPrice = budget / shares;
  return { budget, tranches, avgPrice, belowNowPct: (1 - avgPrice / price) * 100 };
}
