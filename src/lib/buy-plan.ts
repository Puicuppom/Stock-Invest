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

/** ราคาตั้งซื้อ 3 ไม้: ถ้าใกล้แนวรับอยู่แล้ว (≤2%) ไม้แรกซื้อได้เลย · แนวรับไม่พอ ใช้ระยะความผันผวน (ATR) แทน */
export function trancheLevels(price: number, supports: PriceZone[], atr: number | null): { price: number; now: boolean; why: string }[] {
  const sup = supports.map(z => z.price).filter(p => p < price * 1.02).sort((a, b) => b - a);
  const step = atr && atr > 0 ? atr : price * 0.03;
  const out: { price: number; now: boolean; why: string }[] = [];
  if (sup[0] != null && price <= sup[0] * 1.02) out.push({ price, now: true, why: "ใกล้แนวรับแล้ว ซื้อได้เลย" });
  for (const s of sup) {
    if (out.length >= 3) break;
    if (out.some(o => Math.abs(o.price - s) / s < 0.015)) continue;
    if (s >= price) continue;
    out.push({ price: s, now: false, why: `แนวรับ ${out.filter(o => !o.now).length + 1}` });
  }
  while (out.length < 3) {
    const base = out.length ? out[out.length - 1].price : price;
    out.push({ price: base - step * 1.5, now: false, why: "ต่ำลงอีก ~1.5 เท่าความผันผวนรายวัน" });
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
