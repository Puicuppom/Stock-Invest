/* แถบ "ภาพรวมวันนี้" บนการ์ดวันนี้ทำอะไรดี: ตลาด US เปิด/ปิด · ประกาศถัดไป · หุ้นในพอร์ตที่ขยับแรงสุด
 * คำนวณที่หน้าหลักแล้วส่งไปกับ todayPlan:v1 (หน้าปรับพอร์ตใช้ชุดเดียวกัน) */
import { upcomingMacro, nyToMs } from "./macro-calendar";
import type { ChipSignal } from "@/hooks/useSrWatchlistTags";

export interface GlanceNext { at: number; day: string; time: string | null; title: string; id?: string }
export interface GlanceMover { id: string; symbol: string; pct: number }
export interface TodayGlance { next: GlanceNext | null; movers: GlanceMover[]; /** % เปลี่ยนแปลงวันนี้ของทั้งพอร์ต (ถ่วงตามมูลค่า รวมเงินสด) */ dayPct?: number | null }

const TZ = "Asia/Bangkok";
const bkkKey = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(ms));
const bkkTime = (ms: number) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
const sym = (id: string) => id.split("::")[0];

export function buildGlance(
  heldIds: string[], watchIds: string[], signals: Record<string, ChipSignal | undefined>,
  pct: (id: string) => number | null, now = Date.now(),
): TodayGlance {
  // ประกาศถัดไปใน 7 วัน: เศรษฐกิจ US + XD/งบของหุ้นที่ถือ/จับตา
  const cands: GlanceNext[] = upcomingMacro(now, 7).filter(e => e.at > now).map(e => ({ at: e.at, day: bkkKey(e.at), time: bkkTime(e.at), title: e.title }));
  const today = bkkKey(now);
  for (const id of new Set([...heldIds, ...watchIds])) {
    const d = signals[id]?.dates; if (!d) continue;
    const add = (iso: string | null, what: string) => {
      if (!iso || iso < today) return;
      const at = d.market === "US" ? nyToMs(iso, "09:30") : Date.parse(`${iso}T10:00:00+07:00`);
      if (at - now > 7 * 86400_000) return;
      cands.push({ at, day: iso, time: null, title: `${sym(id)} ${what}`, id });
    };
    add(d.xd, "XD"); add(d.earnings, "งบ");
  }
  cands.sort((a, b) => a.at - b.at);
  const movers = heldIds.map(id => ({ id, symbol: sym(id), pct: pct(id) }))
    .filter((m): m is GlanceMover => m.pct != null && Number.isFinite(m.pct))
    .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct)).slice(0, 2);
  return { next: cands[0] ?? null, movers };
}

/* วันหยุดตลาด US (NYSE) · อัปเดตปีละครั้ง */
export const US_HOLIDAYS = new Set(["2026-12-25", "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24"]);
/** สถานะตลาด US ตอนนี้ (เวลา 9:30–16:00 นิวยอร์ก ปรับเวลาฤดูร้อน/หนาวเอง) */
export function usMarketClock(now = Date.now()): { open: boolean; label: string; text: string } {
  const ny = (ms: number) => {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" }).formatToParts(new Date(ms));
    const g = (t: string) => p.find(x => x.type === t)?.value ?? "";
    return { date: `${g("year")}-${g("month")}-${g("day")}`, wd: g("weekday"), min: Number(g("hour")) * 60 + Number(g("minute")) };
  };
  const tradingDay = (n: ReturnType<typeof ny>) => !["Sat", "Sun"].includes(n.wd) && !US_HOLIDAYS.has(n.date);
  const dur = (ms: number) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? `${m} นาที` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} ชม.`; };
  const n = ny(now);
  if (tradingDay(n) && n.min >= 570 && n.min < 960) return { open: true, label: "US ปิดอีก", text: dur(nyToMs(n.date, "16:00") - now) };
  // หาวันเปิดถัดไป
  for (let k = 0; k < 10; k++) {
    const d = ny(now + k * 86400_000);
    if (!tradingDay(d) || (k === 0 && d.min >= 570)) continue;
    const at = nyToMs(d.date, "09:30");
    if (at <= now) continue;
    return at - now < 20 * 3600_000 ? { open: false, label: "US เปิดอีก", text: dur(at - now) } : { open: false, label: "US เปิด", text: `${new Intl.DateTimeFormat("th-TH", { timeZone: TZ, weekday: "short" }).format(new Date(at))} ${bkkTime(at)}` };
  }
  return { open: false, label: "US", text: "ปิด" };
}
