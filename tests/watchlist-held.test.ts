/* หุ้นที่ถืออยู่ต้องอยู่ใน Watchlist ครบ · ลบเองแล้วไม่เด้งกลับ */
import { describe, expect, it } from "vitest";
import { addHeld } from "@/hooks/useWatchlistSync";
import { heldStocks } from "@/lib/portfolio-summary";
import type { WatchlistItem } from "@/lib/types";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const W = (...s: string[]) => s.map(x => ({ symbol: x, market: "US" }) as WatchlistItem);

describe("addHeld", () => {
  it("เพิ่มหุ้นที่ถือแต่ยังไม่อยู่ในรายการ ไว้บนสุด", () => {
    const st = mem();
    expect(addHeld(W("NVDA", "MU"), W("NVDA", "NFLX"), st)?.map(i => i.symbol)).toEqual(["NFLX", "NVDA", "MU"]);
  });
  it("ครบแล้ว = ไม่เปลี่ยน", () => {
    expect(addHeld(W("NVDA", "NFLX"), W("NFLX", "NVDA"), mem())).toBeNull();
  });
  it("ลบออกเองหลังเคยเพิ่มแล้ว → ไม่เพิ่มกลับ · ขายหมดแล้วซื้อใหม่ → เพิ่มใหม่", () => {
    const st = mem();
    addHeld(W(), W("NFLX"), st);
    expect(addHeld(W(), W("NFLX"), st)).toBeNull();          // ผู้ใช้ลบ NFLX ทิ้ง
    expect(addHeld(W(), W(), st)).toBeNull();                // ขายหมด
    expect(addHeld(W(), W("NFLX"), st)?.map(i => i.symbol)).toEqual(["NFLX"]); // ซื้อกลับ
  });
});

describe("heldStocks", () => {
  it("รวมทุกพอร์ต · พอร์ตบาทเอาเฉพาะหุ้นไทย (รหัสคล้ายหุ้น US ในพอร์ตบาท = กองทุน) · ไม่เอาเงินสด", () => {
    const pfs = [
      { cur: "USD" as const, assets: [{ name: "NFLX", shares: 1 }, { name: "USD", shares: 5 }, { name: "PTT.BK", shares: 1 }] },
      { cur: "THB" as const, assets: [{ name: "SCBRMS", shares: 1 }, { name: "K-USA-A(A)", shares: 1 }, { name: "CPALL.BK", shares: 1 }, { name: "THB", shares: 1 }] },
      { cur: "USD" as const, assets: [{ name: "nflx", shares: 2 }] },
    ];
    expect(heldStocks(pfs)).toEqual([
      { symbol: "NFLX", market: "US" }, { symbol: "PTT", market: "TH" }, { symbol: "CPALL", market: "TH" },
    ]);
  });
});
