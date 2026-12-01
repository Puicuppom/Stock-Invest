/* ปฏิทินประกาศเศรษฐกิจ US ที่ตลาดจับตา — วันเวลาจากตารางทางการ (เวลานิวยอร์ก)
 *  FED: federalreserve.gov/monetarypolicy/fomccalendars.htm (ผลออก 14:00 ET วันที่ 2 ของการประชุม)
 *  CPI / การจ้างงาน: bls.gov/schedule · PCE / GDP: bea.gov/news/schedule (08:30 ET)
 * เก็บเป็นเวลานิวยอร์ก แล้วแปลงเป็นเวลาไทยตอนแสดง → เวลาฤดูร้อน/หนาวถูกเสมอ
 * อัปเดตปีละครั้งเมื่อหน่วยงานประกาศตารางปีใหม่ (ปกติประกาศล่วงหน้าเกือบปี) */

export type MacroKind = "fed" | "cpi" | "jobs" | "pce";
export interface MacroEvent { kind: MacroKind; at: number; title: string; note?: string }

const INFO: Record<MacroKind, { title: string; time: string }> = {
  fed: { title: "FED ดอกเบี้ย", time: "14:00" },
  cpi: { title: "เงินเฟ้อ CPI", time: "08:30" },
  jobs: { title: "การจ้างงาน (Non-farm)", time: "08:30" },
  pce: { title: "เงินเฟ้อ PCE", time: "08:30" },
};

/** [วันที่นิวยอร์ก, หมายเหตุ?] */
const DATES: Record<MacroKind, [string, string?][]> = {
  fed: [["2026-12-09", "พร้อม Dot plot"], ["2027-01-27"], ["2027-03-17"], ["2027-04-28"], ["2027-06-09"], ["2027-07-28"], ["2027-09-15"], ["2027-11-17"]],
  cpi: ["2026-12-10", "2027-01-13", "2027-02-11", "2027-03-10", "2027-04-13", "2027-05-12", "2027-06-10", "2027-07-14", "2027-08-11", "2027-09-14", "2027-10-14", "2027-11-10", "2027-12-10"].map(d => [d] as [string]),
  jobs: ["2026-12-04", "2027-01-08", "2027-02-05", "2027-03-05", "2027-04-02", "2027-05-07", "2027-06-04", "2027-07-02", "2027-08-06", "2027-09-03", "2027-10-08", "2027-11-05", "2027-12-03"].map(d => [d] as [string]),
  pce: [["2026-12-23", "พร้อม GDP"], ["2027-01-28", "พร้อม GDP ไตรมาส 4"], ["2027-02-25", "พร้อม GDP"], ["2027-03-31", "พร้อม GDP"], ["2027-04-29", "พร้อม GDP ไตรมาส 1"], ["2027-05-27", "พร้อม GDP"], ["2027-06-25", "พร้อม GDP"], ["2027-07-29", "พร้อม GDP ไตรมาส 2"], ["2027-08-25", "พร้อม GDP"], ["2027-09-30", "พร้อม GDP"], ["2027-10-28", "พร้อม GDP ไตรมาส 3"], ["2027-11-24", "พร้อม GDP"], ["2027-12-22", "พร้อม GDP"]],
};

/** เวลานิวยอร์ก → เวลาจริง (ms) รองรับเวลาฤดูร้อนด้วย Intl */
export function nyToMs(date: string, hm: string): number {
  const [y, m, d] = date.split("-").map(Number), [hh, mm] = hm.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(guess));
  const g = (t: string) => Number(parts.find(p => p.type === t)?.value);
  const asNy = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"));
  return guess + (guess - asNy);
}

export const MACRO_EVENTS: MacroEvent[] = (Object.keys(DATES) as MacroKind[])
  .flatMap(kind => DATES[kind].map(([d, note]) => ({ kind, at: nyToMs(d, INFO[kind].time), title: INFO[kind].title, note })))
  .sort((a, b) => a.at - b.at);

/** ประกาศที่ยังไม่ผ่าน (นับรวมที่เพิ่งออกไม่เกิน 1 ชม.) ภายใน days วัน */
export function upcomingMacro(now = Date.now(), days = 45): MacroEvent[] {
  return MACRO_EVENTS.filter(e => e.at > now - 3600_000 && e.at < now + days * 86400_000);
}

/** ตารางที่มีอยู่หมดเมื่อไร (ไว้เตือนให้อัปเดต) */
export const MACRO_LAST = MACRO_EVENTS.at(-1)?.at ?? 0;
