/* Stage Analysis (แนวคิดของ Stan Weinstein) — แบ่งชีวิตหุ้นเป็น 4 ช่วง จากราคาเทียบเส้นเฉลี่ย 150 วัน (≈30 สัปดาห์)
 *  2 ขาขึ้น  = ราคาเหนือเส้น + เส้นชี้ขึ้น
 *  4 ขาลง   = ราคาใต้เส้น + เส้นชี้ลง
 *  3 ยอด    = หลังขาขึ้น เส้นเริ่มแบน/ราคาแกว่งรอบเส้น
 *  1 ฐาน    = หลังขาลง เส้นเริ่มแบน/ราคาแกว่งรอบเส้น
 * เปลี่ยน Stage ต่อเมื่อยืนได้ครบ N แท่ง (กันสลับไปมา) · สูตรเดียวใช้ทั้งเว็บ (หน้าหุ้น / Watchlist / กราฟ / หน้าปรับพอร์ต) */
import type { Candle } from "./types";

export type Stage = 1 | 2 | 3 | 4;

export const STAGE_INFO: Record<Stage, { name: string; color: string; tip: string; why: string }> = {
  1: { name: "ฐาน", color: "#eab308", tip: "รอดูก่อน", why: "หลังลงมานาน ราคาเริ่มวิ่งออกข้าง เส้นเฉลี่ยแบน" },
  2: { name: "ขาขึ้น", color: "#22c55e", tip: "ช่วงที่ควรถือ/ทยอยซื้อ", why: "ราคาอยู่เหนือเส้นเฉลี่ยที่ชี้ขึ้น" },
  3: { name: "ยอด", color: "#fb923c", tip: "ระวัง ทยอยขายบางส่วน", why: "ขึ้นต่อไม่ไหว ราคาแกว่งรอบเส้นเฉลี่ยที่เริ่มแบน" },
  4: { name: "ขาลง", color: "#ef4444", tip: "เลี่ยง ไม่ถัวเพิ่ม", why: "ราคาอยู่ใต้เส้นเฉลี่ยที่ชี้ลง" },
};

export interface StageOpts { period: number; slopeBars: number; flatPct: number; confirm: number }
/** รายวัน: SMA150 · ความชันวัดจาก 20 วัน · ยืนยัน 5 วัน */
export const DAILY_STAGE: StageOpts = { period: 150, slopeBars: 20, flatPct: 1, confirm: 5 };
/** รายสัปดาห์: SMA30 สัปดาห์ (เส้นเดียวกันโดยประมาณ) */
export const WEEKLY_STAGE: StageOpts = { period: 30, slopeBars: 4, flatPct: 1, confirm: 1 };

export interface StageResult {
  stages: (Stage | null)[];
  sma: (number | null)[];
  changes: { index: number; stage: Stage }[];
  current: Stage | null;
  /** จำนวนแท่งที่อยู่ใน Stage ปัจจุบัน */
  bars: number;
}

export function computeStages(candles: Candle[], o: StageOpts = DAILY_STAGE): StageResult {
  const n = candles.length;
  const sma: (number | null)[] = new Array(n).fill(null);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += candles[i].close;
    if (i >= o.period) sum -= candles[i - o.period].close;
    if (i >= o.period - 1) sma[i] = sum / o.period;
  }
  const stages: (Stage | null)[] = new Array(n).fill(null);
  const changes: { index: number; stage: Stage }[] = [];
  let cur: Stage | null = null, pending: Stage | null = null, count = 0;
  for (let i = 0; i < n; i++) {
    const m = sma[i], prev = i >= o.slopeBars ? sma[i - o.slopeBars] : null;
    if (m == null || prev == null) continue;
    const slope = (m / prev - 1) * 100, above = candles[i].close > m;
    let raw: Stage;
    if (above && slope > o.flatPct) raw = 2;
    else if (!above && slope < -o.flatPct) raw = 4;
    else raw = cur === 2 || cur === 3 ? 3 : cur === 4 || cur === 1 ? 1 : slope >= 0 ? 3 : 1;
    if (cur == null) { cur = raw; changes.push({ index: i, stage: raw }); }
    else if (raw !== cur) {
      if (raw === pending) count++; else { pending = raw; count = 1; }
      if (count >= o.confirm) {
        cur = raw; pending = null; count = 0;
        const at = i - o.confirm + 1;
        changes.push({ index: at, stage: raw });
        for (let k = at; k < i; k++) stages[k] = raw;
      }
    } else { pending = null; count = 0; }
    stages[i] = cur;
  }
  const last = changes.at(-1);
  return { stages, sma, changes, current: cur, bars: last ? n - last.index : 0 };
}

/** สรุปสั้นของ Stage ปัจจุบัน (ใช้ในการ์ด/ชิป/API) */
export function stageNow(candles: Candle[]): { stage: Stage; bars: number } | null {
  const r = computeStages(candles, DAILY_STAGE);
  return r.current ? { stage: r.current, bars: r.bars } : null;
}
