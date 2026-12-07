/* รูปแบบแท่งเทียน: จับถูกแบบ · แยกค้อน/คนแขวนคอด้วยแนวโน้ม · ดาวมาจากบริบท · รูปแบบที่ล้มเหลวไม่แสดง */
import { describe, expect, it } from "vitest";
import { findCandlePatterns } from "@/lib/candle-patterns";
import type { Candle, StockData } from "@/lib/types";

type C = [open: number, high: number, low: number, close: number, volume?: number];
/** แท่งธรรมดา (ตัวเล็ก ไส้สั้น) ไล่จาก start ไป end แบบเส้นตรง */
function drift(n: number, from: number, to: number): C[] {
  return Array.from({ length: n }, (_, i) => {
    const o = from + ((to - from) * i) / n, c = from + ((to - from) * (i + 1)) / n;
    return [o, Math.max(o, c) + 0.3, Math.min(o, c) - 0.3, c, 1000];
  });
}
function stock(rows: C[], zones: StockData["zones"] = []): StockData {
  const candles: Candle[] = rows.map(([open, high, low, close, volume = 1000], i) => ({ date: new Date(Date.UTC(2025, 0, 2 + i)).toISOString().slice(0, 10), open, high, low, close, volume }));
  return { candles, zones, market: "US" } as unknown as StockData;
}
const HAMMER: C = [80.5, 81, 76, 80.8, 2500];   // ไส้ล่างยาว ปิดใกล้จุดสูง วอลุ่ม 2.5 เท่า

describe("findCandlePatterns", () => {
  it("ค้อนหลังขาลง ที่แนวรับ วอลุ่มหนุน และวันถัดไปปิดสูงกว่า = ★★★", () => {
    const d = stock([...drift(40, 100, 81), HAMMER, [81, 83, 80.8, 82.6, 1200]], [{ type: "support", price: 76.5, strength: 3 } as StockData["zones"][number]]);
    const [p] = findCandlePatterns(d);
    expect(p).toMatchObject({ id: "hammer", side: "bull", ago: 1, stars: 3 });
    expect(p.checks.map(c => c.state)).toEqual(["yes", "yes", "yes", "yes"]);
  });
  it("หน้าตาค้อนแต่เกิดหลังขาขึ้น = คนแขวนคอ (สัญญาณลง)", () => {
    const d = stock([...drift(40, 60, 81), HAMMER]);
    expect(findCandlePatterns(d)[0]).toMatchObject({ id: "hanging-man", side: "bear" });
  });
  it("ไม่มีแนวโน้มก่อนหน้า → ไม่นับเป็นค้อน", () => {
    const d = stock([...drift(40, 80, 80.5), HAMMER]);
    expect(findCandlePatterns(d).find(p => p.id === "hammer")).toBeUndefined();
  });
  it("ค้อนที่วันถัดไปหลุดจุดต่ำ = ล้มเหลว ไม่แสดง", () => {
    const d = stock([...drift(40, 100, 81), HAMMER, [80, 80.2, 74, 75]]);
    expect(findCandlePatterns(d).find(p => p.id === "hammer")).toBeUndefined();
  });
  it("ยืนยันแล้วแต่วันหลัง ๆ ปิดหลุดจุดต่ำของรูปแบบ = ล้มเหลว ไม่แสดง", () => {
    const d = stock([...drift(40, 100, 81), HAMMER, [81, 83, 80.8, 82.6], [82, 82.2, 77, 77.5], [77, 77.2, 74, 75]]);
    expect(findCandlePatterns(d).find(p => p.id === "hammer")).toBeUndefined();
  });
  it("Bullish Engulfing วันล่าสุด = รอวันถัดไปยืนยัน", () => {
    const d = stock([...drift(40, 100, 82), [82, 82.3, 80, 80.2], [79.8, 83.5, 79.5, 83.2, 1100]]);
    const p = findCandlePatterns(d)[0];
    expect(p).toMatchObject({ id: "bull-engulf", ago: 0 });
    expect(p.checks.find(c => c.id === "confirm")?.state).toBe("wait");
  });
  it("Morning Star (3 แท่ง) ไม่นับแท่งในรูปแบบซ้ำเป็นรูปแบบเล็ก", () => {
    const d = stock([...drift(40, 100, 85), [85, 85.2, 80, 80.3], [80, 80.6, 79.4, 80.1], [80.4, 84.6, 80.2, 84.2]]);
    const ps = findCandlePatterns(d);
    expect(ps[0].id).toBe("morning-star");
    expect(ps.filter(p => p.ago <= 2).length).toBe(1);
  });
  it("Bearish Engulfing หลังขาขึ้น", () => {
    const d = stock([...drift(40, 60, 80), [80, 82, 79.8, 81.8], [82.2, 82.4, 79, 79.3]]);
    expect(findCandlePatterns(d)[0]).toMatchObject({ id: "bear-engulf", side: "bear" });
  });
  it("ข้อมูลน้อยกว่า 40 วัน → ไม่วิเคราะห์", () => {
    expect(findCandlePatterns(stock(drift(20, 100, 80)))).toEqual([]);
  });
});
