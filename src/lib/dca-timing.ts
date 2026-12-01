/* พฤติกรรมราคา: DCA วันไหนดี (ดูจากราคาปิดย้อนหลัง ~3 ปี)
 * 1) วันในสัปดาห์: ราคาวันนั้นเทียบค่าเฉลี่ยของสัปดาห์เดียวกัน → วันไหนมักถูกกว่า
 * 2) ช่วงของเดือน: จำลอง DCA เดือนละครั้งในแต่ละช่วง → ทุนเฉลี่ยต่างกันเท่าไหร่
 * เป็นแนวโน้มในอดีต ต่างกันไม่มาก และไม่รับประกันอนาคต */
import type { Candle } from "./types";

export const WEEKDAY_TH = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัส", "ศุกร์", "เสาร์"];
export interface WeekdayStat { day: number; label: string; diffPct: number; n: number }
export interface MonthStat { key: string; label: string; from: number; to: number; avgCost: number; vsMonthStartPct: number; n: number }
export interface DcaTiming { years: number; weekdays: WeekdayStat[]; bestDay: WeekdayStat; worstDay: WeekdayStat; months: MonthStat[]; bestMonth: MonthStat; spreadPct: number }

const BUCKETS: [string, string, number, number][] = [
  ["early", "ต้นเดือน (1–7)", 1, 7],
  ["mid1", "สัปดาห์ 2 (8–14)", 8, 14],
  ["mid2", "สัปดาห์ 3 (15–21)", 15, 21],
  ["late", "ปลายเดือน (22–31)", 22, 31],
];

export function dcaTiming(candles: Candle[], days = 756): DcaTiming | null {
  const c = candles.slice(-days).filter(x => x.close > 0 && /^\d{4}-\d{2}-\d{2}/.test(x.date));
  if (c.length < 250) return null;
  const d = c.map(x => { const t = new Date(`${x.date.slice(0, 10)}T00:00:00Z`); return { x, wd: t.getUTCDay(), dom: t.getUTCDate(), ym: x.date.slice(0, 7), t: t.getTime() }; });

  // 1) วันในสัปดาห์ (เทียบค่าเฉลี่ยสัปดาห์เดียวกัน · ตัดผลของแนวโน้มขึ้น/ลงทั้งสัปดาห์ออก)
  const weeks = new Map<number, typeof d>();
  for (const r of d) { const monday = r.t - ((r.wd + 6) % 7) * 864e5; const w = weeks.get(monday) ?? []; w.push(r); weeks.set(monday, w); }
  const acc = new Map<number, { s: number; n: number }>();
  for (const w of weeks.values()) {
    if (w.length < 4) continue;
    const mean = w.reduce((s, r) => s + r.x.close, 0) / w.length;
    for (const r of w) { const a = acc.get(r.wd) ?? { s: 0, n: 0 }; a.s += (r.x.close / mean - 1) * 100; a.n++; acc.set(r.wd, a); }
  }
  const weekdays = [1, 2, 3, 4, 5].map(day => { const a = acc.get(day) ?? { s: 0, n: 0 }; return { day, label: WEEKDAY_TH[day], diffPct: a.n ? a.s / a.n : 0, n: a.n }; }).filter(w => w.n >= 20);
  if (weekdays.length < 3) return null;
  const sortedW = [...weekdays].sort((a, b) => a.diffPct - b.diffPct);

  // 2) ช่วงของเดือน: DCA วันทำการแรกของแต่ละช่วงทุกเดือน (เงินเท่ากัน) → ทุนเฉลี่ย
  const months = new Map<string, typeof d>();
  for (const r of d) { const m = months.get(r.ym) ?? []; m.push(r); months.set(r.ym, m); }
  const full = [...months.values()].filter(m => m.length >= 15);
  const firstCost = (() => { let sh = 0; for (const m of full) sh += 1 / m[0].x.close; return full.length / sh; })();
  const mStats: MonthStat[] = BUCKETS.map(([key, label, from, to]) => {
    let sh = 0, n = 0;
    for (const m of full) { const r = m.find(z => z.dom >= from && z.dom <= to); if (r) { sh += 1 / r.x.close; n++; } }
    const avgCost = n ? n / sh : NaN;
    return { key, label, from, to, avgCost, vsMonthStartPct: (avgCost / firstCost - 1) * 100, n };
  }).filter(m => m.n >= 10 && Number.isFinite(m.avgCost));
  if (!mStats.length) return null;
  const bestMonth = [...mStats].sort((a, b) => a.avgCost - b.avgCost)[0];
  const worstM = [...mStats].sort((a, b) => b.avgCost - a.avgCost)[0];
  return {
    years: Math.round((c.length / 252) * 10) / 10,
    weekdays, bestDay: sortedW[0], worstDay: sortedW[sortedW.length - 1],
    months: mStats, bestMonth, spreadPct: (worstM.avgCost / bestMonth.avgCost - 1) * 100,
  };
}
