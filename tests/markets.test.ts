/* แถบสินทรัพย์หลัก: คิดเปลี่ยนแปลงจากราคาปิดก่อนหน้า · เส้นกราฟย่อ · ข้อมูลไม่พอ = ข้าม */
import { describe, expect, it } from "vitest";
import { MARKETS, parseMarketChart } from "@/lib/markets";

const sp = MARKETS.find(m => m.id === "sp500")!;
const chart = (price: number | undefined, prev: number | undefined, closes: (number | null)[]) =>
  ({ chart: { result: [{ meta: { regularMarketPrice: price, chartPreviousClose: prev, regularMarketTime: 1 }, indicators: { quote: [{ close: closes }] } }] } });

describe("parseMarketChart", () => {
  it("ราคา เปลี่ยนแปลง และ % เทียบราคาปิดก่อนหน้า (แบบในภาพ: 7,298.75 −6.25)", () => {
    const r = parseMarketChart(sp, chart(7298.75, 7305, [7305, null, 7290, 7298.75]))!;
    expect(r.change).toBeCloseTo(-6.25, 6);
    expect(r.changePercent).toBeCloseTo(-0.0856, 3);
    expect(r.spark[0]).toBe(7305);                 // จุดแรก = ราคาปิดก่อนหน้า (เส้นประ)
    expect(r.spark.at(-1)).toBe(7298.75);
    expect(r.spark.includes(null as unknown as number)).toBe(false);
  });
  it("จุดเยอะ → ย่อเหลือไม่เกิน ~50 จุด แต่จุดสุดท้ายยังเป็นราคาล่าสุด", () => {
    const closes = Array.from({ length: 280 }, (_, i) => 100 + i / 10);
    const r = parseMarketChart(sp, chart(127.9, 100, closes))!;
    expect(r.spark.length).toBeLessThanOrEqual(52);
    expect(r.spark.at(-1)).toBe(127.9);
  });
  it("ไม่มีราคาปิดก่อนหน้า → ข้าม", () => {
    expect(parseMarketChart(sp, chart(100, undefined, [100]))).toBeNull();
  });
});
