import { beforeEach, describe, expect, it } from "vitest";
import { assetValueUsd, heldIds, isFundAsset } from "@/lib/today-actions";

// localStorage จำลอง (ฟังก์ชันอ่านเรตและ NAV จากเครื่อง)
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: k => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: k => void store.delete(k),
    clear: () => store.clear(), key: () => null, length: 0,
  } as Storage;
  store.set("fxMid:v1", "35");
  store.set("priceCache:v1", JSON.stringify({ "K-USA-A(A)": { price: 20, navDate: "2026-12-01" }, KFGG: { price: 10, navDate: "2026-12-01" } }));
});
const price = (id: string) => ({ "MSFT::US": 400, "PTT::TH": 35 } as Record<string, number>)[id] ?? null;
const fx = 35 * (1 - 0.0018);

describe("พอร์ตผสมสกุลเงิน (มูลค่าเป็น USD)", () => {
  it("หุ้น US = จำนวน × ราคา", () => {
    expect(assetValueUsd({ name: "MSFT", shares: 10, avgCost: 300, target: 50 }, price)).toBe(4000);
  });
  it("หุ้นไทย .BK ราคาเป็นบาท → หารเรต", () => {
    expect(assetValueUsd({ name: "PTT.BK", shares: 100, avgCost: 30, target: 10 }, price)).toBeCloseTo(3500 / fx, 6);
  });
  it("กองทุนไทย ใช้ NAV ที่จำไว้ → หารเรต", () => {
    expect(assetValueUsd({ name: "K-USA-A(A)", shares: 1000, avgCost: 15, target: 20 }, price)).toBeCloseTo(20000 / fx, 6);
  });
  it("รหัสกองทุนหน้าตาเหมือนหุ้น US (KFGG) แต่มี NAV → นับเป็นกองทุน", () => {
    expect(isFundAsset({ name: "KFGG", shares: 1, avgCost: 1, target: 0 })).toBe(true);
    expect(isFundAsset({ name: "MSFT", shares: 1, avgCost: 1, target: 0 })).toBe(false);
  });
  it("ยังไม่มีเรต → ตัวเงินบาทเป็น 0 (ไม่เอาบาทไปบวกเป็นดอลลาร์)", () => {
    store.delete("fxMid:v1");
    expect(assetValueUsd({ name: "PTT.BK", shares: 100, avgCost: 30, target: 10 }, price)).toBe(0);
  });
  it("หุ้นที่ใช้ดึงสัญญาณ ไม่รวมกองทุนและเงินสด", () => {
    const ids = heldIds({ assets: [
      { name: "MSFT", shares: 1, avgCost: 1, target: 0 }, { name: "KFGG", shares: 1, avgCost: 1, target: 0 },
      { name: "USD", shares: 100, avgCost: 1, target: 0, kind: "cash" }, { name: "PTT.BK", shares: 1, avgCost: 1, target: 0 },
    ] });
    expect(ids).toEqual(["MSFT::US", "PTT::TH"]);
  });
});
