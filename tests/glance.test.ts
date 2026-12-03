import { describe, expect, it } from "vitest";
import { usMarketClock } from "@/lib/today-glance";

describe("สถานะตลาด US (usMarketClock)", () => {
  it("10:00 นิวยอร์ก วันทำการ → เปิดอยู่", () => {
    expect(usMarketClock(Date.parse("2026-12-03T15:00:00Z")).open).toBe(true);
  });
  it("หลัง 16:00 นิวยอร์ก → ปิด", () => {
    expect(usMarketClock(Date.parse("2026-12-03T21:30:00Z")).open).toBe(false);
  });
  it("วันเสาร์ → ปิด · บอกเวลาเปิดครั้งถัดไป", () => {
    const c = usMarketClock(Date.parse("2026-12-05T15:00:00Z"));
    expect(c.open).toBe(false);
    expect(c.label).toContain("US");
  });
  it("วันคริสต์มาส → ปิด", () => {
    expect(usMarketClock(Date.parse("2026-12-25T15:00:00Z")).open).toBe(false);
  });
  it("ฤดูร้อน (กรกฎาคม) 9:30 นิวยอร์ก = 13:30 UTC → เปิด", () => {
    expect(usMarketClock(Date.parse("2027-07-07T13:45:00Z")).open).toBe(true);
    expect(usMarketClock(Date.parse("2027-07-07T13:15:00Z")).open).toBe(false);
  });
});
