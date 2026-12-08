/* ส่งแท่งราคาแบบอัดแน่น (คอลัมน์) — เล็กกว่ารูปแบบ {date,open,high,low,close,volume} ต่อแท่งราว 45%
 * วันที่เก็บเป็น "ห่างจากแท่งก่อนกี่วัน" (ส่วนใหญ่ 1 หรือ 3) · ถอดกลับได้ค่าเดิมทุกตัว (tests/candle-pack.test.ts) */
import type { Candle } from "./types";

export interface PackedCandles { d0: string; dd: number[]; o: number[]; h: number[]; l: number[]; c: number[]; v: number[] }

const DAY = 86_400_000;
const dayMs = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** ใช้ได้เฉพาะแท่งรายวันที่วันที่เป็น YYYY-MM-DD (แท่งรายชั่วโมง/นาที → คืน null ให้ส่งแบบเดิม) */
export function packCandles(cs: Candle[]): PackedCandles | null {
  if (!cs.length || cs.some(c => !/^\d{4}-\d{2}-\d{2}$/.test(c.date))) return null;
  const dd: number[] = [];
  let prev = dayMs(cs[0].date);
  for (const c of cs) { const t = dayMs(c.date); dd.push(Math.round((t - prev) / DAY)); prev = t; }
  return { d0: cs[0].date, dd, o: cs.map(c => c.open), h: cs.map(c => c.high), l: cs.map(c => c.low), c: cs.map(c => c.close), v: cs.map(c => c.volume) };
}

export function unpackCandles(p: PackedCandles): Candle[] {
  const out: Candle[] = [];
  let t = dayMs(p.d0);
  for (let i = 0; i < p.dd.length; i++) {
    t += p.dd[i] * DAY;
    out.push({ date: isoDay(t), open: p.o[i], high: p.h[i], low: p.l[i], close: p.c[i], volume: p.v[i] });
  }
  return out;
}

/** ข้อมูลหุ้นที่มากับ ?pack=1 → แปลงแท่งกลับเป็นรูปแบบปกติ (ไม่มี cp = ส่งแบบเดิมมาแล้ว) */
export function unpackStock<T extends { candles?: Candle[]; cp?: PackedCandles }>(json: T): T {
  if (json && json.cp && !json.candles) { const { cp, ...rest } = json; return { ...rest, candles: unpackCandles(cp) } as T; }
  return json;
}
