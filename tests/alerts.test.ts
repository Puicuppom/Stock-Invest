import { describe, expect, it } from "vitest";
import { digestOf, dueSummary, summaryOf, type Alert } from "@/lib/alerts";

const al = (p: Partial<Alert>): Alert => ({ title: "t", body: "b", url: "/", tag: "x", key: Math.random().toString(), kind: "move", held: false, g: "up", chip: "X", ...p } as Alert);
// เวลา (UTC) ที่ใช้ทดสอบ: 3 ธ.ค. 2026 = วันพฤหัส · ตลาด US เปิด 09:30 นิวยอร์ก = 14:30 UTC (เวลาฤดูหนาว)
const utc = (s: string) => Date.parse(s);

describe("รวมแจ้งเตือนเป็นข้อความเดียว (digestOf)", () => {
  it("เรื่องเดียว → ส่งเรื่องนั้นตรง ๆ", () => {
    expect(digestOf([al({ title: "🚀 NVDA +6%" })]).title).toBe("🚀 NVDA +6%");
  });
  it("หลายเรื่อง → หัวบอกจำนวน · 1 บรรทัดต่อกลุ่ม · หุ้นที่ถืออยู่มาก่อน · เกิน 3 ตัวบอก +n", () => {
    const n = digestOf([
      al({ g: "sr", chip: "AAA" }), al({ g: "sr", chip: "BBB", held: true }), al({ g: "sr", chip: "CCC" }), al({ g: "sr", chip: "DDD" }),
      al({ g: "up", chip: "NVDA +6%" }),
    ]);
    expect(n.title).toContain("สรุป 5 เรื่อง");
    const lines = n.body.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^🚀/);   // ลำดับกลุ่มตามความสำคัญ (ขึ้นแรงก่อนแนวรับ)
    expect(lines[1]).toMatch(/^🎯 ใกล้แนวรับ BBB/);
    expect(lines[1]).toContain("+1");
  });
  it("มีหลุดจุดตัดขาดทุน → หัวเป็น ⚠️", () => {
    expect(digestOf([al({ g: "stop" }), al({ g: "up" })]).title.startsWith("⚠️")).toBe(true);
  });
});

describe("รอบสรุป (dueSummary)", () => {
  it("08:30 ไทยหลังคืนที่ตลาด US เปิด → สรุปเช้า", () => {
    expect(dueSummary(utc("2026-12-03T01:30:00Z"), {})?.id).toBe("am");   // 08:30 ไทย วันพฤหัส
  });
  it("ส่งไปแล้ววันนี้ → ไม่ส่งซ้ำ", () => {
    const s = dueSummary(utc("2026-12-03T01:30:00Z"), {})!;
    expect(dueSummary(utc("2026-12-03T02:30:00Z"), { [s.key]: 1 })).toBeNull();
  });
  it("ก่อนตลาด US เปิด (07:00 นิวยอร์ก) → สรุปก่อนเปิด", () => {
    expect(dueSummary(utc("2026-12-03T12:00:00Z"), {})?.id).toBe("pre");
  });
  it("เช้าวันจันทร์ (ตลาดปิดเสาร์-อาทิตย์) → ไม่มีสรุปเช้า", () => {
    expect(dueSummary(utc("2026-12-07T01:30:00Z"), {})).toBeNull();
  });
  it("วันคริสต์มาส (ตลาดปิด) → ไม่มีสรุปก่อนเปิด", () => {
    expect(dueSummary(utc("2026-12-25T12:00:00Z"), {})).toBeNull();
  });
});

describe("เนื้อหาสรุป (summaryOf)", () => {
  it("ไม่มีอะไรเกิดขึ้น → บอกว่าเรียบร้อย", () => {
    expect(summaryOf({ id: "am", key: "k" }, [], []).body).toContain("เรียบร้อย");
  });
  it("ขึ้น/ลงแรง ≥5% แยกบรรทัด", () => {
    const b = summaryOf({ id: "am", key: "k" }, [
      { sym: "NVDA", held: true, pct: 6.2, ext: null, sup: null, res: null, market: "US" },
      { sym: "TSLA", held: false, pct: -7, ext: null, sup: null, res: null, market: "US" },
    ], []).body;
    expect(b).toContain("🚀 เมื่อคืน NVDA +6.2%");
    expect(b).toContain("🔻 เมื่อคืน TSLA −7.0%");
  });
});
