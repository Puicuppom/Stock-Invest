/**
 * เช็คสุขภาพแหล่งข้อมูล (ราคา US · ราคาหุ้นไทย · วิเคราะห์หุ้น · เรตแลกเงิน · NAV กองทุน · ฐานข้อมูล)
 * เรียกจากรอบแจ้งเตือน (cron) ทุก ~1 ชม. · พังติดกัน 2 รอบ → push แจ้งเจ้าของครั้งเดียว · กลับมาปกติ → แจ้งอีกครั้ง
 */
import { fetchLiveQuotes } from "./yahoo-quote";
import { fetchFx } from "./valuation-currency";
import { fundNav, navAgeDays } from "./fund";
import { isCash, loadPortfolios } from "./portfolio-summary";
import { getStockData } from "./stock-service";
import { cloudConfig, readRow, writeRow, rowKey } from "./cloud-store";

export type CheckId = "quotes" | "thai" | "analysis" | "fx" | "fund" | "db";
export const CHECK_NAME: Record<CheckId, string> = {
  quotes: "ราคาหุ้น US (Yahoo)", thai: "ราคาหุ้นไทย (Yahoo)", analysis: "ข้อมูลวิเคราะห์หุ้น",
  fx: "เรตแลกเงิน USD/THB", fund: "NAV กองทุนไทย", db: "ฐานข้อมูลพอร์ต",
};
export type CheckResult = { id: CheckId; ok: boolean; ms: number; detail?: string };
export type HealthState = { at: number; results: CheckResult[]; fails: Partial<Record<CheckId, number>>; down: CheckId[] };

const HEALTH_ROW = () => rowKey("health");
const EVERY_MS = 55 * 60_000;            // เช็คราวชั่วโมงละครั้ง (cron เรียกทุก 15 นาที)
const FAIL_STREAK = 2;                   // พังติดกัน 2 รอบถึงจะแจ้ง (กันสะดุดชั่วคราว)

async function timed(id: CheckId, fn: () => Promise<string | true>): Promise<CheckResult> {
  const t = Date.now();
  try {
    const r = await Promise.race([fn(), new Promise<string>(res => setTimeout(() => res("หมดเวลา 20 วินาที"), 20_000))]);
    return r === true ? { id, ok: true, ms: Date.now() - t } : { id, ok: false, ms: Date.now() - t, detail: r };
  } catch (e) {
    return { id, ok: false, ms: Date.now() - t, detail: e instanceof Error ? e.message.slice(0, 120) : "error" };
  }
}

export async function runChecks(): Promise<CheckResult[]> {
  return Promise.all([
    timed("quotes", async () => { const q = await fetchLiveQuotes(["MSFT", "AAPL"]); return q.some(x => x.price > 0) || "ไม่ได้ราคา"; }),
    timed("thai", async () => { const q = await fetchLiveQuotes(["PTT.BK"]); return q.some(x => x.price > 0) || "ไม่ได้ราคา"; }),
    timed("analysis", async () => { const d = await getStockData("MSFT", "US", { screening: true }); return (!!d && d.lastClose > 0) || "ไม่ได้ข้อมูล"; }),
    timed("fx", async () => { const f = await fetchFx("USD", "THB"); return (!!f && f.rate > 20 && f.rate < 60) || "ไม่ได้เรต"; }),
    timed("fund", async () => {
      // เช็คกองที่ถืออยู่จริง (พอร์ตบาท) ก่อน · ไม่มีค่อยใช้ K-USA-A(A)
      const held = await loadPortfolios().then(r => r.pfs.filter(p => p.cur === "THB").flatMap(p => p.assets)
        .map(a => String(a.name ?? "").trim()).find(n => n && !isCash({ name: n }) && !/\.BK$/i.test(n))).catch(() => undefined);
      const n = await fundNav(held || "K-USA-A(A)");
      if (!n || !(n.nav > 0)) return "ไม่ได้ NAV";
      // NAV เก่าเกิน 5 วัน (เผื่อเสาร์-อาทิตย์ + วันหยุด) = แหล่งข้อมูลค้าง
      return navAgeDays(n.date) <= 5 || `NAV ค้างตั้งแต่ ${n.date}`;
    }),
    timed("db", async () => { if (!cloudConfig()) return "ยังไม่ตั้งค่าฐานข้อมูล"; await readRow(HEALTH_ROW()); return true; }),
  ]);
}

export async function loadHealth(): Promise<HealthState | null> {
  return readRow<HealthState>(HEALTH_ROW()).catch(() => null);
}

/** เช็คถ้าถึงรอบ · คืนข้อความที่ควรแจ้ง (พังใหม่ / กลับมาปกติ) */
export async function healthTick(now = Date.now(), force = false): Promise<{ state: HealthState; notify: { title: string; body: string } | null } | null> {
  const prev = await loadHealth();
  if (!force && prev && now - prev.at < EVERY_MS && !prev.down.length && !Object.keys(prev.fails).length) return null;
  if (!force && prev && now - prev.at < 10 * 60_000) return null;   // กำลังพัง → เช็คถี่ขึ้น แต่ไม่เกิน 10 นาทีครั้ง
  const results = await runChecks();
  const fails: HealthState["fails"] = {};
  for (const r of results) if (!r.ok) fails[r.id] = (prev?.fails[r.id] ?? 0) + 1;
  const wasDown = new Set(prev?.down ?? []);
  const down = (Object.keys(fails) as CheckId[]).filter(id => (fails[id] ?? 0) >= FAIL_STREAK || wasDown.has(id));
  const newlyDown = down.filter(id => !wasDown.has(id));
  const recovered = [...wasDown].filter(id => !fails[id]);
  const state: HealthState = { at: now, results, fails, down };
  await writeRow(HEALTH_ROW(), state).catch(() => {});
  let notify: { title: string; body: string } | null = null;
  if (newlyDown.length) {
    notify = { title: "⚠️ InvestPui: แหล่งข้อมูลมีปัญหา", body: newlyDown.map(id => `• ${CHECK_NAME[id]} — ${results.find(r => r.id === id)?.detail ?? "ใช้งานไม่ได้"}`).join("\n") + "\nราคาในแอปอาจเป็นราคาเก่า" };
  } else if (recovered.length) {
    notify = { title: "✅ InvestPui: กลับมาปกติแล้ว", body: recovered.map(id => `• ${CHECK_NAME[id]}`).join("\n") };
  }
  return { state, notify };
}
