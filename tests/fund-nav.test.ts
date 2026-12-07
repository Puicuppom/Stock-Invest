/* NAV กองทุน: ก.ล.ต. ค้าง → ใช้ Finnomena ที่ใหม่กว่า */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fundNav, navAgeDays } from "@/lib/fund";

const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() + 7 * 3600_000 - n * 86400_000).toISOString().slice(0, 10);

function mockSources(secDate: string | null, finDate: string | null) {
  vi.stubEnv("SEC_API_KEY", "k");
  vi.stubGlobal("fetch", async (url: string) => {
    const u = String(url);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (u.includes("general-info/profiles")) return json({ items: [{ proj_id: "P1", proj_abbr_name: "K-USA", fund_class_name: "K-USA-A(A)", proj_name_th: "เค ยูเอสเอ", fund_status: "Registered" }] });
    if (u.includes("daily-info/nav")) return secDate ? json({ items: [{ fund_class_name: "K-USA-A(A)", nav_date: secDate, last_val: 14.36 }] }) : new Response(null, { status: 204 });
    if (u.includes("/public/list")) return json([{ id: "F1", short_code: "K-USA-A(A)", name_th: "เค ยูเอสเอ" }]);
    if (u.includes("/latest")) return finDate ? json({ data: { value: 15.1, date: finDate, d_change: 0.5 } }) : json({}, 500);
    return json({}, 404);
  });
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("fundNav", () => {
  it("navAgeDays นับเป็นวันตามเวลาไทย", () => {
    expect(navAgeDays(today)).toBe(0);
    expect(navAgeDays(daysAgo(7))).toBe(7);
  });
  it("ก.ล.ต. สดอยู่ → ใช้ ก.ล.ต.", async () => {
    mockSources(daysAgo(1), today);
    const n = await fundNav("K-USA-A(A)");
    expect(n?.source).toBe("sec");
  });
  it("ก.ล.ต. ค้างเป็นสัปดาห์ → ใช้ Finnomena ที่ใหม่กว่า (ชื่อ/รหัสคงเดิม)", async () => {
    mockSources(daysAgo(7), daysAgo(1));
    const n = await fundNav("K-USA-A(B)".replace("B", "A"));
    expect(n).toMatchObject({ source: "finnomena", nav: 15.1, date: daysAgo(1), code: "K-USA-A(A)" });
  });
  it("Finnomena ใช้ไม่ได้ → ยังได้ค่าจาก ก.ล.ต. (เก่าดีกว่าไม่มี)", async () => {
    mockSources(daysAgo(7), null);
    expect((await fundNav("K-USA-A(A)"))?.source).toBe("sec");
  });
});

describe("fundNav: ก.ล.ต. ขาดบางคลาสในช่วงล่าสุด", () => {
  it("ช่วง 12 วันล่าสุดมีแต่คลาสอื่น → ย้อนหาคลาสที่ต้องการจากช่วงก่อนหน้า", async () => {
    vi.stubEnv("SEC_API_KEY", "k");
    vi.stubGlobal("fetch", async (url: string) => {
      const u = String(url);
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (u.includes("general-info/profiles")) return json({ items: [{ proj_id: "P1", proj_abbr_name: "K-USA", fund_class_name: "K-USA-A(A)", proj_name_th: "x", fund_status: "Registered" }, { proj_id: "P1", proj_abbr_name: "K-USA", fund_class_name: "K-USA-SSF", proj_name_th: "x", fund_status: "Registered" }] });
      if (u.includes("daily-info/nav")) {
        const recent = new URL(u).searchParams.get("end_nav_date") === daysAgo(0);
        return json({ items: recent
          ? [{ fund_class_name: "K-USA-SSF", nav_date: daysAgo(10), last_val: 13.3 }, { fund_class_name: "K-USA-A(D)", nav_date: daysAgo(10), last_val: 9.9 }]
          : [{ fund_class_name: "K-USA-A(A)", nav_date: daysAgo(14), last_val: 14.0 }, { fund_class_name: "K-USA-A(A)", nav_date: daysAgo(13), last_val: 14.7 }] });
      }
      return json({});
    });
    const n = await fundNav("K-USA-A(A)", "sec");
    expect(n).toMatchObject({ nav: 14.7, date: daysAgo(13) });
    expect(n?.changePercent).toBeCloseTo(5, 0);
  });
});
