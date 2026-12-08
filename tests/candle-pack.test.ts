/* แท่งราคาแบบอัดแน่น: ถอดกลับได้ค่าเดิมทุกตัว (รวมช่องวันหยุด/ข้ามปี) และเล็กลงจริง */
import { describe, expect, it } from "vitest";
import { packCandles, unpackCandles, unpackStock } from "@/lib/candle-pack";
import type { Candle } from "@/lib/types";

const days = ["2025-12-29", "2025-12-30", "2025-12-31", "2026-01-02", "2026-01-05", "2026-01-06", "2026-02-16", "2026-11-26", "2026-11-28", "2026-12-04"];
const cs: Candle[] = days.map((date, i) => ({ date, open: 150.1 + i, high: 153.43 + i, low: 0.000123 * (i + 1), close: 151.72 - i, volume: 206435700 + i }));

describe("candle-pack", () => {
  it("ถอดกลับได้ค่าเดิมทุกตัว", () => {
    const p = packCandles(cs)!;
    expect(unpackCandles(p)).toEqual(cs);
  });
  it("เล็กกว่ารูปแบบเดิมเกิน 35%", () => {
    const many: Candle[] = Array.from({ length: 400 }, (_, i) => ({ date: new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10), open: 153.1, high: 153.43, low: 149.22, close: 151.72, volume: 206435700 }));
    expect(JSON.stringify(packCandles(many)).length).toBeLessThan(JSON.stringify(many).length * 0.65);
  });
  it("แท่งที่ไม่ใช่รายวัน (มีเวลา) → ไม่อัด ส่งแบบเดิม", () => {
    expect(packCandles([{ ...cs[0], date: "2026-12-04T14:30:00Z" }])).toBeNull();
  });
  it("unpackStock: มี cp → แปลงเป็น candles · แบบเดิม → คืนตามเดิม", () => {
    const json = { lastClose: 1, cp: packCandles(cs)! };
    expect(unpackStock(json as never)).toEqual({ lastClose: 1, candles: cs });
    const plain = { lastClose: 1, candles: cs };
    expect(unpackStock(plain)).toBe(plain);
  });
});
