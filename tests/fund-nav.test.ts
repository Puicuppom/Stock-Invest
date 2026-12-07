/* NAV กองทุน: ก.ล.ต. ค้าง → ใช้ NAV จากเว็บ บลจ. (Eastspring) ที่ใหม่กว่า */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fundNav, navAgeDays } from "@/lib/fund";
import { _resetAmcMemo, parseEastspring } from "@/lib/amc-nav";

const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() + 7 * 3600_000 - n * 86400_000).toISOString().slice(0, 10);
/** เที่ยงคืนเวลาไทยของวันนั้น (แบบที่เว็บ Eastspring ใส่ใน /Date(ms)/) */
const msOf = (d: string) => Date.parse(d) - 7 * 3600_000;
/** หน้าเว็บ Eastspring จำลอง: JSON ฝังในหน้า เข้ารหัส &quot; แบบของจริง */
const esRow = (code: string, nav: string, date: string, pct: string) =>
  `{&quot;FundCode&quot;:&quot;${code}&quot;,&quot;FundName&quot;:&quot;กองทุน ${code}&quot;,&quot;RiskLevel&quot;:&quot;8&quot;,&quot;NAVPerUnit&quot;:&quot;${nav}&quot;,&quot;NAVDate&quot;:&quot;\\/Date(${msOf(date)})\\/&quot;,&quot;NAV&quot;:&quot;752,367,089.85&quot;,&quot;Remarks3&quot;:&quot;\\u003cimg data-navcode=\\&quot;${code}\\&quot;/\\u003e&quot;,&quot;PercentChange&quot;:&quot; ${pct}%\\u003ci class=\\&quot;fa\\&quot;\\u003e&quot;,&quot;Ordinal&quot;:70}`;
const esPage = (...rows: string[]) => `<html><script>var data = [${rows.join(",")}];</script></html>`;

function mockSources(secDate: string | null, es: string | null, secNav = 16.7542) {
  vi.stubEnv("SEC_API_KEY", "k");
  vi.stubGlobal("fetch", async (url: string) => {
    const u = String(url);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (u.includes("general-info/profiles")) return json({ items: [{ proj_id: "P9", proj_abbr_name: "ES-GOLDRMF", fund_class_name: "ES-GOLDRMF-H", proj_name_th: "ทองคำแท่งเพื่อการเลี้ยงชีพ-H", fund_status: "Registered" }] });
    if (u.includes("daily-info/nav")) return secDate ? json({ items: [{ fund_class_name: "ES-GOLDRMF-H", nav_date: secDate, last_val: secNav }] }) : new Response(null, { status: 204 });
    if (u.includes("eastspring.co.th")) return es != null ? new Response(es, { status: 200 }) : new Response("blocked", { status: 403 });
    return json({}, 404);
  });
}
beforeEach(() => _resetAmcMemo());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("parseEastspring", () => {
  it("อ่านรหัส NAV วันที่ (เวลาไทย) และ % เปลี่ยน จากข้อมูลที่ฝังในหน้าเว็บ", () => {
    const m = parseEastspring(esPage(esRow("ES-GOLDRMF-H", "17.2443", "2026-12-04", "-0.3093"), esRow("ES-GOLDRMF-UH", "21.9627", "2026-12-04", "+ 0.0214")));
    expect(m.get("ES-GOLDRMF-H")).toMatchObject({ nav: 17.2443, date: "2026-12-04", changePercent: -0.3093 });
    expect(m.get("ES-GOLDRMF-UH")).toMatchObject({ nav: 21.9627, changePercent: 0.0214 });
  });
  it("วันที่ที่เว็บส่งเป็นเที่ยงคืน UTC+8 (ของจริง: 1796313600000 = 4 ธ.ค. 2569)", () => {
    const html = esPage(esRow("ES-GOLDRMF-H", "17.2443", "2026-12-04", "-0.3093")).replace(String(msOf("2026-12-04")), "1796313600000");
    expect(parseEastspring(html).get("ES-GOLDRMF-H")?.date).toBe("2026-12-04");
  });
  it("หน้าเว็บเปลี่ยนรูปแบบ → ไม่ได้อะไร (ไม่เดาค่า)", () => {
    expect(parseEastspring("<html>ปิดปรับปรุง</html>").size).toBe(0);
  });
});

describe("fundNav", () => {
  it("navAgeDays นับเป็นวันตามเวลาไทย", () => {
    expect(navAgeDays(today)).toBe(0);
    expect(navAgeDays(daysAgo(7))).toBe(7);
  });
  it("ก.ล.ต. สดอยู่ → ใช้ ก.ล.ต. (ไม่ดึงเว็บ บลจ.)", async () => {
    mockSources(daysAgo(1), esPage(esRow("ES-GOLDRMF-H", "17.2443", today, "-0.3")));
    expect((await fundNav("ES-GOLDRMF-H"))?.source).toBe("sec");
  });
  it("ก.ล.ต. ค้างเป็นสัปดาห์ → ใช้ NAV จากเว็บ Eastspring ที่ใหม่กว่า", async () => {
    mockSources(daysAgo(12), esPage(esRow("ES-GOLDRMF-H", "17.2443", daysAgo(2), "-0.3093")));
    expect(await fundNav("ES-GOLDRMF-H")).toMatchObject({ source: "eastspring", nav: 17.2443, date: daysAgo(2), code: "ES-GOLDRMF-H", changePercent: -0.3093 });
  });
  it("เว็บ บลจ. บล็อก/ไม่มีกองนี้ → ยังใช้ค่า ก.ล.ต. (เก่าดีกว่าไม่มี)", async () => {
    mockSources(daysAgo(12), null);
    expect((await fundNav("ES-GOLDRMF-H"))?.source).toBe("sec");
    _resetAmcMemo();
    mockSources(daysAgo(12), esPage(esRow("ES-OTHER", "10", daysAgo(1), "0")));
    expect((await fundNav("ES-GOLDRMF-H"))?.source).toBe("sec");
  });
  it("ค่าจากเว็บ บลจ. ต่างจาก ก.ล.ต. เกิน 15% = น่าจะอ่านผิด ไม่ใช้", async () => {
    mockSources(daysAgo(12), esPage(esRow("ES-GOLDRMF-H", "172.443", daysAgo(1), "0")));
    expect((await fundNav("ES-GOLDRMF-H"))?.source).toBe("sec");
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
