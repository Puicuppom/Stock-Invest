import { beforeEach, describe, expect, it, vi } from "vitest";

// แหล่งข้อมูลจำลอง: สลับให้พัง/ปกติได้
const ok: { quotes: boolean; navDate?: string } = { quotes: true };
const db = new Map<string, unknown>();
vi.mock("@/lib/yahoo-quote", () => ({ fetchLiveQuotes: async (s: string[]) => (ok.quotes || s[0] === "PTT.BK" ? [{ symbol: s[0], price: 100 }] : []) }));
vi.mock("@/lib/valuation-currency", () => ({ fetchFx: async () => ({ rate: 35, timestamp: 0 }) }));
vi.mock("@/lib/fund", () => ({ fundNav: async () => ({ nav: 20, date: ok.navDate ?? new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) }), navAgeDays: (d: string) => Math.round((Date.now() + 7 * 3600_000 - Date.parse(d)) / 86400_000) }));
vi.mock("@/lib/stock-service", () => ({ getStockData: async () => ({ lastClose: 400 }) }));
vi.mock("@/lib/cloud-store", () => ({
  cloudConfig: () => ({ url: "x", key: "k", sync: "s" }), rowKey: (s: string) => `s__${s}`,
  readRow: async (k: string) => db.get(k) ?? null, writeRow: async (k: string, d: unknown) => void db.set(k, d),
}));
const { healthTick } = await import("@/lib/health");

beforeEach(() => { db.clear(); ok.quotes = true; ok.navDate = undefined; });
const H = 3600_000;

describe("เช็คสุขภาพแหล่งข้อมูล", () => {
  it("ทุกอย่างปกติ → ไม่แจ้ง", async () => {
    const r = await healthTick(1_000_000, true);
    expect(r?.notify).toBeNull();
    expect(r?.state.down).toEqual([]);
  });
  it("พังรอบเดียว → ยังไม่แจ้ง (กันสะดุดชั่วคราว) · พังรอบที่ 2 → แจ้งครั้งเดียว", async () => {
    ok.quotes = false;
    expect((await healthTick(1 * H, true))?.notify).toBeNull();
    const second = await healthTick(2 * H, true);
    expect(second?.notify?.title).toContain("มีปัญหา");
    expect(second?.notify?.body).toContain("ราคาหุ้น US");
    expect((await healthTick(3 * H, true))?.notify).toBeNull();   // ยังพังอยู่ → ไม่แจ้งซ้ำ
  });
  it("NAV กองทุนค้างเกิน 5 วัน = นับว่าแหล่งข้อมูลมีปัญหา", async () => {
    ok.navDate = "2020-01-01";
    await healthTick(1 * H, true);
    const r = await healthTick(2 * H, true);
    expect(r?.state.down).toContain("fund");
    expect(r?.notify?.body).toContain("NAV ค้าง");
  });
  it("กลับมาใช้ได้ → แจ้งว่าปกติแล้ว", async () => {
    ok.quotes = false;
    await healthTick(1 * H, true); await healthTick(2 * H, true);
    ok.quotes = true;
    const r = await healthTick(3 * H, true);
    expect(r?.notify?.title).toContain("กลับมาปกติ");
    expect(r?.state.down).toEqual([]);
  });
  it("ไม่บังคับ: เพิ่งเช็คไปเมื่อกี้และปกติ → ข้าม (ไม่เปลืองเวลา cron)", async () => {
    await healthTick(10 * H, true);
    expect(await healthTick(10 * H + 15 * 60_000)).toBeNull();
    expect(await healthTick(11 * H)).not.toBeNull();
  });
});
