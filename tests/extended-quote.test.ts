/* ราคานอกเวลา: ก่อนเปิด / หลังปิด / รอบกลางคืน — เลือกตัวที่ใหม่ที่สุดและใหม่กว่าราคาปิด */
import { describe, expect, it } from "vitest";
import { pickExtended } from "@/lib/yahoo-quote";

const close = 1_796_418_001;           // ปิดวันศุกร์ 16:00 ET
const base = { regularMarketPrice: 138.81, regularMarketTime: close, marketState: "CLOSED" };

describe("pickExtended", () => {
  it("หลังปิดอย่างเดียว", () => {
    expect(pickExtended({ ...base, postMarketPrice: 133.63, postMarketTime: close + 14_000 }, close + 15_000)).toMatchObject({ session: "post", price: 133.63 });
  });
  it("รอบกลางคืนใหม่กว่าหลังปิด → แสดงรอบกลางคืน", () => {
    const r = pickExtended({ ...base, postMarketPrice: 133.63, postMarketTime: close + 14_000, overnightMarketPrice: 135, overnightMarketTime: close + 20_000 }, close + 21_000);
    expect(r).toMatchObject({ session: "night", price: 135 });
    expect(r!.changePercent).toBeCloseTo((135 / 138.81 - 1) * 100, 6);
  });
  it("ตลาดเปิดปกติ → ไม่แสดงราคานอกเวลา", () => {
    expect(pickExtended({ ...base, marketState: "REGULAR", overnightMarketPrice: 135, overnightMarketTime: close + 20_000 }, close + 21_000)).toBeNull();
  });
  it("ราคานอกเวลาเก่าเกิน 16 ชม. (เช่น หลังปิดวันศุกร์ ตอนคืนวันอาทิตย์) → ไม่แสดง", () => {
    expect(pickExtended({ ...base, postMarketPrice: 133.63, postMarketTime: close + 14_000 }, close + 50 * 3600)).toBeNull();
  });
});
