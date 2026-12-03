import { describe, expect, it } from "vitest";
import { MAX_DEPTH, SPLIT, trancheLevels } from "@/lib/buy-plan";

describe("แผนซื้อ 3 ไม้ (trancheLevels)", () => {
  it("ได้ 3 ไม้ ราคาเรียงจากสูงไปต่ำ ไม่ลึกเกินเพดาน 25%", () => {
    const lv = trancheLevels(100, [95, 88, 80], 3);
    expect(lv).toHaveLength(3);
    for (let i = 1; i < 3; i++) expect(lv[i].price).toBeLessThan(lv[i - 1].price);
    for (const l of lv) expect(l.price).toBeGreaterThanOrEqual(100 * (1 - MAX_DEPTH) - 1e-9);
  });
  it("อยู่ใกล้แนวรับ (≤2%) → ไม้แรกซื้อได้เลยที่ราคาตอนนี้", () => {
    const lv = trancheLevels(100, [99], 2);
    expect(lv[0]).toMatchObject({ price: 100, now: true });
  });
  it("ไม่มีแนวรับ → แบ่งระยะเองตาม ATR (3–7% ของราคา)", () => {
    const lv = trancheLevels(200, [], 1);   // ATR ต่ำมาก → ใช้ขั้นต่ำ 3%
    expect(lv[0].price).toBeCloseTo(194, 5);
    const big = trancheLevels(200, [], 50);  // ATR สูง → ไม่เกิน 7%
    expect(big[0].price).toBeCloseTo(186, 5);
  });
  it("ไม่ใช้แนวรับที่ลึกเกิน 25% หรือสูงกว่าราคา", () => {
    const lv = trancheLevels(100, [130, 60], 3);
    expect(lv.some(l => l.price === 130 || l.price === 60)).toBe(false);
  });
  it("สัดส่วนเงิน 3 ไม้รวมเป็น 100%", () => {
    expect(SPLIT.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
  });
});
