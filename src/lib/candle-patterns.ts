/* รูปแบบแท่งเทียน 5 วันล่าสุด + ความน่าเชื่อจากบริบท (แบบที่คนดูกราฟเก่ง ๆ ใช้)
 * รูปแบบเดียวกันน่าเชื่อต่างกันมาก ขึ้นกับว่า: เกิดหลังแนวโน้มที่จะกลับไหม · ที่แนวรับ/ต้านไหม · วอลุ่มหนุนไหม · วันถัดไปยืนยันไหม
 * เป็นเครื่องมือช่วยดู ไม่ใช่คำแนะนำซื้อขาย */
import type { Candle, StockData } from "./types";
import { completedCandles } from "./screener";

export type PatternSide = "bull" | "bear" | "neutral";
export type CheckState = "yes" | "no" | "wait";
export interface PatternCheck { id: "trend" | "level" | "volume" | "confirm"; label: string; state: CheckState }
export interface CandlePattern {
  id: string;
  /** ชื่อไทยสั้น ๆ */
  name: string;
  /** ชื่อสากล */
  en: string;
  side: PatternSide;
  /** ความหมายภาษาคน 1 ประโยค */
  meaning: string;
  /** วันที่ของแท่งสุดท้ายในรูปแบบ */
  date: string;
  /** ห่างจากวันล่าสุดกี่วันทำการ (0 = วันล่าสุด) */
  ago: number;
  /** แท่งในรูปแบบ (ไว้วาดรูปจิ๋ว) */
  bars: number;
  stars: 1 | 2 | 3;
  checks: PatternCheck[];
}

const LOOKBACK = 5;

type Def = { id: string; name: string; en: string; side: PatternSide; bars: 1 | 2 | 3; needs: "down" | "up" | null; meaning: string; test: (c: Candle[], i: number, k: Ctx) => boolean };
type Ctx = { avgBody: number };

const body = (c: Candle) => Math.abs(c.close - c.open);
const range = (c: Candle) => c.high - c.low;
const upper = (c: Candle) => c.high - Math.max(c.open, c.close);
const lower = (c: Candle) => Math.min(c.open, c.close) - c.low;
const green = (c: Candle) => c.close > c.open;
const red = (c: Candle) => c.close < c.open;
const mid = (c: Candle) => (c.open + c.close) / 2;
const long = (c: Candle, k: Ctx) => body(c) >= k.avgBody * 1.2 && body(c) >= range(c) * 0.55;
const small = (c: Candle, k: Ctx) => body(c) <= k.avgBody * 0.5;
/** หัวค้อน: ไส้ล่างยาว ≥ 2 เท่าตัวแท่ง ไส้บนสั้น */
const hammerShape = (c: Candle) => range(c) > 0 && lower(c) >= Math.max(body(c) * 2, range(c) * 0.55) && upper(c) <= range(c) * 0.15;
/** ค้อนคว่ำ: ไส้บนยาว ไส้ล่างสั้น */
const invertedShape = (c: Candle) => range(c) > 0 && upper(c) >= Math.max(body(c) * 2, range(c) * 0.55) && lower(c) <= range(c) * 0.15;

const DEFS: Def[] = [
  // 3 แท่ง (ให้ความสำคัญก่อน)
  { id: "morning-star", name: "ดาวรุ่ง", en: "Morning Star", side: "bull", bars: 3, needs: "down", meaning: "ลงแรง → ลังเล → ขึ้นแรง สัญญาณกลับตัวขึ้นแบบคลาสสิก",
    test: (c, i, k) => red(c[i - 2]) && long(c[i - 2], k) && small(c[i - 1], k) && green(c[i]) && c[i].close > mid(c[i - 2]) },
  { id: "evening-star", name: "ดาวค่ำ", en: "Evening Star", side: "bear", bars: 3, needs: "up", meaning: "ขึ้นแรง → ลังเล → ลงแรง สัญญาณกลับตัวลงแบบคลาสสิก",
    test: (c, i, k) => green(c[i - 2]) && long(c[i - 2], k) && small(c[i - 1], k) && red(c[i]) && c[i].close < mid(c[i - 2]) },
  { id: "three-soldiers", name: "สามทหาร", en: "Three White Soldiers", side: "bull", bars: 3, needs: "down", meaning: "เขียวยาว 3 วันติด ปิดสูงขึ้นทุกวัน ผู้ซื้อคุมต่อเนื่อง",
    test: (c, i, k) => [c[i - 2], c[i - 1], c[i]].every(x => green(x) && long(x, k) && upper(x) <= body(x) * 0.5) && c[i - 1].close > c[i - 2].close && c[i].close > c[i - 1].close },
  { id: "three-crows", name: "สามอีกา", en: "Three Black Crows", side: "bear", bars: 3, needs: "up", meaning: "แดงยาว 3 วันติด ปิดต่ำลงทุกวัน ผู้ขายคุมต่อเนื่อง",
    test: (c, i, k) => [c[i - 2], c[i - 1], c[i]].every(x => red(x) && long(x, k) && lower(x) <= body(x) * 0.5) && c[i - 1].close < c[i - 2].close && c[i].close < c[i - 1].close },
  // 2 แท่ง
  { id: "bull-engulf", name: "กลืนกินขาขึ้น", en: "Bullish Engulfing", side: "bull", bars: 2, needs: "down", meaning: "แท่งเขียวกลืนแท่งแดงเมื่อวานทั้งแท่ง ผู้ซื้อกลับมาคุม",
    test: (c, i) => red(c[i - 1]) && green(c[i]) && c[i].open <= c[i - 1].close && c[i].close >= c[i - 1].open && body(c[i]) > body(c[i - 1]) },
  { id: "bear-engulf", name: "กลืนกินขาลง", en: "Bearish Engulfing", side: "bear", bars: 2, needs: "up", meaning: "แท่งแดงกลืนแท่งเขียวเมื่อวานทั้งแท่ง ผู้ขายกลับมาคุม",
    test: (c, i) => green(c[i - 1]) && red(c[i]) && c[i].open >= c[i - 1].close && c[i].close <= c[i - 1].open && body(c[i]) > body(c[i - 1]) },
  { id: "piercing", name: "แทงทะลุ", en: "Piercing Line", side: "bull", bars: 2, needs: "down", meaning: "เปิดต่ำแต่ปิดกลับขึ้นเกินครึ่งแท่งแดงเมื่อวาน แรงซื้อเริ่มสู้",
    test: (c, i, k) => red(c[i - 1]) && long(c[i - 1], k) && green(c[i]) && c[i].open < c[i - 1].close && c[i].close > mid(c[i - 1]) && c[i].close < c[i - 1].open },
  { id: "dark-cloud", name: "เมฆดำ", en: "Dark Cloud Cover", side: "bear", bars: 2, needs: "up", meaning: "เปิดสูงแต่ปิดลงต่ำกว่าครึ่งแท่งเขียวเมื่อวาน แรงขายเริ่มมา",
    test: (c, i, k) => green(c[i - 1]) && long(c[i - 1], k) && red(c[i]) && c[i].open > c[i - 1].close && c[i].close < mid(c[i - 1]) && c[i].close > c[i - 1].open },
  { id: "bull-harami", name: "ตั้งท้องขาขึ้น", en: "Bullish Harami", side: "bull", bars: 2, needs: "down", meaning: "แท่งเล็กอยู่ในแท่งแดงใหญ่ แรงขายเริ่มแผ่ว",
    test: (c, i, k) => red(c[i - 1]) && long(c[i - 1], k) && small(c[i], k) && Math.max(c[i].open, c[i].close) < c[i - 1].open && Math.min(c[i].open, c[i].close) > c[i - 1].close },
  { id: "bear-harami", name: "ตั้งท้องขาลง", en: "Bearish Harami", side: "bear", bars: 2, needs: "up", meaning: "แท่งเล็กอยู่ในแท่งเขียวใหญ่ แรงซื้อเริ่มแผ่ว",
    test: (c, i, k) => green(c[i - 1]) && long(c[i - 1], k) && small(c[i], k) && Math.max(c[i].open, c[i].close) < c[i - 1].close && Math.min(c[i].open, c[i].close) > c[i - 1].open },
  // 1 แท่ง (หน้าตาเดียวกัน ความหมายขึ้นกับว่าเกิดหลังขาลงหรือขาขึ้น)
  { id: "hammer", name: "ค้อน", en: "Hammer", side: "bull", bars: 1, needs: "down", meaning: "โดนกดลงแรงระหว่างวัน แต่ผู้ซื้อดันกลับมาปิดใกล้จุดสูง",
    test: (c, i) => hammerShape(c[i]) },
  { id: "hanging-man", name: "คนแขวนคอ", en: "Hanging Man", side: "bear", bars: 1, needs: "up", meaning: "หน้าตาเหมือนค้อนแต่เกิดบนยอด มีแรงเทขายระหว่างวัน เริ่มระวัง",
    test: (c, i) => hammerShape(c[i]) },
  { id: "inv-hammer", name: "ค้อนคว่ำ", en: "Inverted Hammer", side: "bull", bars: 1, needs: "down", meaning: "ผู้ซื้อเริ่มลองดันขึ้น แม้ยังโดนขายกลับ ต้องรอวันถัดไปยืนยัน",
    test: (c, i) => invertedShape(c[i]) },
  { id: "shooting-star", name: "ดาวตก", en: "Shooting Star", side: "bear", bars: 1, needs: "up", meaning: "พุ่งขึ้นระหว่างวันแล้วโดนขายกลับมาปิดใกล้จุดต่ำ ผู้ขายเริ่มคุม",
    test: (c, i) => invertedShape(c[i]) },
  { id: "doji", name: "โดจิ", en: "Doji", side: "neutral", bars: 1, needs: null, meaning: "เปิดกับปิดแทบเท่ากัน ผู้ซื้อผู้ขายสูสี ตลาดลังเล",
    test: (c, i) => range(c[i]) > 0 && body(c[i]) <= range(c[i]) * 0.08 },
];

/** แนวโน้มก่อนเกิดรูปแบบ: เทียบราคาปิดก่อนรูปแบบ กับ 10 วันก่อนหน้านั้น */
function priorTrend(c: Candle[], start: number): "up" | "down" | "flat" {
  const a = c[start - 11]?.close, b = c[start - 1]?.close;
  if (!a || !b) return "flat";
  const ch = (b / a - 1) * 100;
  return ch <= -3 ? "down" : ch >= 3 ? "up" : "flat";
}

/** รูปแบบแท่งเทียนที่จบใน 5 วันทำการล่าสุด เรียงจากน่าเชื่อมาก → น้อย (ใหม่กว่าก่อนเมื่อเท่ากัน) */
export function findCandlePatterns(data: StockData): CandlePattern[] {
  const c = completedCandles(data);
  const n = c.length;
  if (n < 40) return [];
  const bodies = c.slice(-40).map(body);
  const k: Ctx = { avgBody: bodies.reduce((s, v) => s + v, 0) / bodies.length || 1e-9 };
  const vol20 = c.slice(-25, -5).map(x => x.volume).filter(v => v > 0);
  const avgVol = vol20.length ? vol20.reduce((s, v) => s + v, 0) / vol20.length : 0;
  const supports = data.zones.filter(z => z.type === "support").map(z => z.price);
  const resists = data.zones.filter(z => z.type === "resistance").map(z => z.price);
  const w60 = c.slice(-60);
  supports.push(Math.min(...w60.map(x => x.low)));
  resists.push(Math.max(...w60.map(x => x.high)));

  const out: CandlePattern[] = [];
  const used = new Set<number>();   // แท่งที่ถูกนับในรูปแบบใหญ่กว่าแล้ว ไม่นับซ้ำเป็นรูปแบบแท่งเดียว
  for (let i = n - 1; i >= n - LOOKBACK; i--) {
    for (const d of DEFS) {
      const start = i - d.bars + 1;
      if (start < 12 || used.has(i)) continue;
      const trend = priorTrend(c, start);
      // ค้อน/คนแขวนคอ ค้อนคว่ำ/ดาวตก หน้าตาเหมือนกัน → แยกด้วยแนวโน้มก่อนหน้า (ไม่มีแนวโน้ม = ไม่นับ)
      if (d.bars === 1 && d.needs && trend !== d.needs) continue;
      if (d.id === "doji" && trend === "flat") continue;
      if (!d.test(c, i, k)) continue;

      const last = c[i];
      const checks: PatternCheck[] = [];
      if (d.side !== "neutral") {
        checks.push({ id: "trend", label: d.side === "bull" ? "หลังราคาลง" : "หลังราคาขึ้น", state: trend === d.needs ? "yes" : "no" });
        const levels = d.side === "bull" ? supports : resists;
        const ref = d.side === "bull" ? Math.min(...c.slice(start, i + 1).map(x => x.low)) : Math.max(...c.slice(start, i + 1).map(x => x.high));
        const near = levels.some(p => p > 0 && Math.abs(ref / p - 1) <= 0.03);
        checks.push({ id: "level", label: d.side === "bull" ? "ที่แนวรับ" : "ที่แนวต้าน", state: near ? "yes" : "no" });
      }
      checks.push({ id: "volume", label: "วอลุ่มหนุน", state: avgVol > 0 && last.volume >= avgVol * 1.3 ? "yes" : "no" });
      const next = c[i + 1];
      const confirmed = !next ? "wait" : d.side === "bull" ? (next.close > last.close ? "yes" : "no") : d.side === "bear" ? (next.close < last.close ? "yes" : "no") : "wait";
      // หลังจากนั้นราคาปิดหลุดจุดต่ำ/ทะลุจุดสูงของรูปแบบ (วันไหนก็ได้) = รูปแบบล้มเหลว ไม่แสดง
      const after = c.slice(i + 1);
      if (d.side === "bull" && after.some(x => x.close < Math.min(...c.slice(start, i + 1).map(y => y.low)))) continue;
      if (d.side === "bear" && after.some(x => x.close > Math.max(...c.slice(start, i + 1).map(y => y.high)))) continue;
      if (d.side !== "neutral") checks.push({ id: "confirm", label: confirmed === "wait" ? "รอวันถัดไปยืนยัน" : "วันถัดไปยืนยัน", state: confirmed });

      const pts = checks.filter(x => x.state === "yes").length;
      const stars = (d.side === "neutral" ? 1 : pts >= 3 ? 3 : pts === 2 ? 2 : 1) as 1 | 2 | 3;
      out.push({ id: d.id, name: d.name, en: d.en, side: d.side, meaning: d.meaning, date: last.date, ago: n - 1 - i, bars: d.bars, stars, checks });
      for (let j = start; j <= i; j++) used.add(j);
      break;   // แท่งนี้ได้รูปแบบแล้ว (DEFS เรียงจากใหญ่ → เล็ก)
    }
  }
  return out.sort((a, b) => b.stars - a.stars || a.ago - b.ago);
}

/** แท่งของรูปแบบพร้อมบริบทก่อนหน้า 2 แท่ง (ไว้วาดรูปจิ๋ว) */
export function patternCandles(data: StockData, p: CandlePattern): { candles: Candle[]; from: number } {
  const c = completedCandles(data);
  const end = c.length - p.ago;
  const start = Math.max(0, end - p.bars - 2);
  return { candles: c.slice(start, end), from: end - p.bars - start };
}
