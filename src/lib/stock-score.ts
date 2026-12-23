/* คะแนนหุ้น 1–10: รวมทุกมุมเป็นเลขเดียว ดูแวบเดียวรู้ว่าน่าสนใจแค่ไหน
 * ใช้เฉพาะข้อมูลที่มีทั้งใน Watchlist (lite) และหน้าหุ้น (ชุดเต็ม) → คะแนนสองที่ตรงกันเสมอ
 * เป็นเครื่องมือช่วยคิด ไม่ใช่คำแนะนำการลงทุน */
import type { StockData } from "./types";
import { technicalRating } from "./indicators";
import { analyzeTrend } from "./trend";
import { estimateHolderCost } from "./holder-cost";
import { completedCandles } from "./screener";

export interface ScorePart { id: string; label: string; score: number; weight: number; note: string }
export interface StockScore { score: number; label: string; tone: "great" | "good" | "mid" | "weak" | "bad"; parts: ScorePart[] }

const clamp = (v: number, lo = 0, hi = 10) => Math.max(lo, Math.min(hi, v));
/** เส้นตรงจาก (x0→y0) ถึง (x1→y1) แล้วตัดขอบ 0–10 */
const lerp = (x: number, x0: number, y0: number, x1: number, y1: number) => clamp(y0 + ((x - x0) / (x1 - x0)) * (y1 - y0));
const growth = (rows?: { value: number }[] | null) => {
  if (!rows || rows.length < 2) return null;
  const a = rows[rows.length - 2].value, b = rows[rows.length - 1].value;
  return a > 0 ? (b / a - 1) * 100 : null;
};

export function scoreLabel(s: number): { label: string; tone: StockScore["tone"] } {
  if (s >= 8) return { label: "น่าสนใจมาก", tone: "great" };
  if (s >= 6.5) return { label: "น่าสนใจ", tone: "good" };
  if (s >= 4.5) return { label: "กลาง ๆ", tone: "mid" };
  if (s >= 3) return { label: "ระวัง", tone: "weak" };
  return { label: "เลี่ยงก่อน", tone: "bad" };
}

export function stockScore(data: StockData, price = data.lastClose): StockScore | null {
  const parts: ScorePart[] = [];
  const done = completedCandles(data);

  // 1) จังหวะกราฟ (สัญญาณเทคนิครวม 23 ตัว)
  const r = technicalRating(done);
  if (r) parts.push({ id: "tech", label: "จังหวะกราฟ", weight: 3, score: clamp((r.score + 1) * 5),
    note: `สัญญาณเทคนิค ${r.label} (ซื้อ ${r.counts.buy} · ขาย ${r.counts.sell})` });

  // 2) แนวโน้ม
  const t = analyzeTrend(data);
  if (t) {
    const s = t.kind === "up" ? (t.strong ? 9 : 7) : t.kind === "down" ? (t.strong ? 1.5 : 3) : 5;
    parts.push({ id: "trend", label: "แนวโน้ม", weight: 1.5, score: s, note: t.label });
  }

  const fv = data.fairValue;
  // 3) ราคาถูกหรือแพง (P/E ตอนนี้ เทียบช่วงปกติของหุ้นเอง)
  const hp = fv.historicalPE, eps = fv.trailingEps;
  if (hp && eps && eps > 0 && price > 0 && hp.high > hp.low) {
    const pe = price / eps;
    const s = pe <= hp.low ? lerp(pe, hp.low * 0.7, 10, hp.low, 8) : pe >= hp.high ? lerp(pe, hp.high, 3, hp.high * 1.4, 0.5) : lerp(pe, hp.low, 8, hp.high, 3);
    parts.push({ id: "value", label: "ราคาเทียบอดีต", weight: 2, score: s,
      note: `P/E ${pe.toFixed(1)} · ช่วงปกติ ${hp.low.toFixed(1)}–${hp.high.toFixed(1)}` });
  }

  // 4) เป้านักวิเคราะห์
  if (fv.analystTarget != null && price > 0) {
    const up = (fv.analystTarget / price - 1) * 100;
    parts.push({ id: "analyst", label: "เป้านักวิเคราะห์", weight: 1, score: up >= 0 ? lerp(up, 0, 4, 40, 9.5) : lerp(up, -20, 0.5, 0, 4),
      note: `เป้าเฉลี่ย ${up >= 0 ? "+" : ""}${up.toFixed(0)}% จากราคานี้` });
  }

  // 5) ผลประกอบการ (รายได้ / กำไร / เงินสดเทียบหนี้)
  const c = data.company;
  if (c) {
    const bits: number[] = [], notes: string[] = [];
    const rev = growth(c.revenue), ni = growth(c.netIncome);
    if (rev != null) { bits.push(rev >= 10 ? 1 : rev < 0 ? 0 : 0.5); notes.push(`รายได้ ${rev >= 0 ? "+" : ""}${rev.toFixed(0)}%`); }
    if (ni != null) { bits.push(ni >= 10 ? 1 : ni < 0 ? 0 : 0.5); notes.push(`กำไร ${ni >= 0 ? "+" : ""}${ni.toFixed(0)}%`); }
    if (c.cash != null && c.debt != null) { bits.push(c.cash >= c.debt ? 1 : c.debt > c.cash * 3 ? 0 : 0.5); notes.push(c.cash >= c.debt ? "เงินสด > หนี้" : "หนี้ > เงินสด"); }
    if (bits.length) parts.push({ id: "biz", label: "ผลประกอบการ", weight: 1.5, score: (bits.reduce((a, b) => a + b, 0) / bits.length) * 10, note: notes.join(" · ") });
  }

  // 6) เทียบทุนคนส่วนใหญ่ (ราคาต่ำกว่าทุนส่วนใหญ่ = ซื้อได้ถูกกว่าคนอื่น)
  if (data.assetKind !== "gold-spot" && price > 0) {
    const sharesOut = fv.marketCap && data.lastClose > 0 ? fv.marketCap / data.lastClose : null;
    const h = estimateHolderCost(done, price, sharesOut);
    if (h && h.avg > 0) {
      const ratio = price / h.avg;
      parts.push({ id: "holder", label: "เทียบทุนคนส่วนใหญ่", weight: 1, score: ratio <= 1 ? lerp(ratio, 0.75, 9, 1, 5.5) : lerp(ratio, 1, 5.5, 1.35, 2),
        note: `ราคา${ratio <= 1 ? "ต่ำ" : "สูง"}กว่าทุนส่วนใหญ่ ${Math.abs((ratio - 1) * 100).toFixed(0)}%` });
    }
  }

  const w = parts.reduce((a, p) => a + p.weight, 0);
  // ข้อมูลน้อยเกินไป (เช่น หุ้นเพิ่ง IPO) → ยังไม่ให้คะแนน
  if (!parts.length || w < 3) return null;
  const raw = parts.reduce((a, p) => a + p.score * p.weight, 0) / w;
  const score = Math.round(clamp(raw, 1, 10) * 10) / 10;
  return { score, ...scoreLabel(score), parts };
}

/** หมวดคะแนน = หัวข้อในหน้าภาพรวม (เทคนิค = การ์ดสัญญาณ · พื้นฐาน = ส่วนพื้นฐานบริษัท) */
export const SCORE_GROUPS = [
  { id: "tech", icon: "📈", label: "เทคนิค", parts: ["tech", "trend", "holder"] },
  { id: "fund", icon: "🏢", label: "พื้นฐาน", parts: ["value", "analyst", "biz"] },
] as const;

export interface ScoreGroup { id: "tech" | "fund"; icon: string; label: string; score: number | null; parts: ScorePart[] }

/** คะแนนเฉลี่ยถ่วงน้ำหนักของแต่ละหมวด (ไม่มีข้อมูล = null) */
export function scoreGroups(s: StockScore): ScoreGroup[] {
  return SCORE_GROUPS.map(g => {
    const parts = s.parts.filter(p => (g.parts as readonly string[]).includes(p.id));
    const w = parts.reduce((a, p) => a + p.weight, 0);
    return { id: g.id, icon: g.icon, label: g.label, parts, score: w ? parts.reduce((a, p) => a + p.score * p.weight, 0) / w : null };
  });
}
