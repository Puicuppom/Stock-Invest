import { buildSrLevels } from "./sr-levels";
import type { PivotLevels, PriceZone, SrMode } from "./types";

/** แนวรับ/ต้านแบบย่อ (เก็บในสัญญาณของแต่ละหุ้น) → ทุกหน้าคิด "ใกล้แนว" จากราคาสดด้วยกติกาเดียวกัน */
export type CompactLevel = { p: number; k: "s" | "r" };

export function compactLevels(pivot: PivotLevels, zones: PriceZone[]): Record<SrMode, CompactLevel[]> {
  const of = (mode: SrMode) => buildSrLevels(pivot, zones, mode)
    .filter(l => l.kind !== "pivot")
    .map(l => ({ p: Math.round(l.price * 10000) / 10000, k: l.kind === "support" ? "s" as const : "r" as const }));
  return { swing: of("swing"), pivot: of("pivot") };
}

/** กติกาเดียวกับ findSrHits: แนวรับใต้ราคาที่ใกล้สุด / แนวต้านเหนือราคาที่ใกล้สุด · ห่างไม่เกิน tolerance % (เช็กแนวรับก่อน) */
export function nearLevel(levels: CompactLevel[] | undefined, price: number, tolerancePercent: number): { kind: "support" | "resistance"; price: number } | null {
  if (!levels?.length || !(price > 0)) return null;
  const near = (lv: number) => lv > 0 && (Math.abs(price - lv) / lv) * 100 <= tolerancePercent;
  const sup = levels.filter(l => l.k === "s" && l.p < price).sort((a, b) => b.p - a.p)[0];
  if (sup && near(sup.p)) return { kind: "support", price: sup.p };
  const res = levels.filter(l => l.k === "r" && l.p > price).sort((a, b) => a.p - b.p)[0];
  if (res && near(res.p)) return { kind: "resistance", price: res.p };
  return null;
}

export type RowTone = "good" | "bad" | "mid" | "ev";
export interface RowSignal { key: string; icon: string; tone: RowTone; title: string }

export const DIP_ICON: Record<string, { icon: string; tone: RowTone }> = {
  good: { icon: "🏷️", tone: "good" }, trap: { icon: "⚠️", tone: "bad" }, watch: { icon: "👀", tone: "mid" }, weak: { icon: "🩹", tone: "mid" },
};

interface SigLike {
  event?: { kind: string; tone: string; text: string; title?: string; days?: number } | null;
  dipKind?: string | null; dipLabel?: string | null; dipShort?: string | null; dipDrawdown?: number | null;
  rev?: { kind: string; dir: "up" | "down"; verdict: string } | null;
  trend?: string | null; trendLabel?: string | null;
}

export interface SignalItem extends RowSignal { text: string }


/** รายการสัญญาณเรียงตามความสำคัญ — ใช้ชุดเดียวกันทุกหน้า:
 *  หน้าหุ้นโชว์ ไอคอน+คำ 3 อันแรก · แถวรายการ (Watchlist/ปรับพอร์ต) โชว์ไอคอนของ 3 อันแรกเดียวกัน */
export function signalList(sig: SigLike | null | undefined, near: "support" | "resistance" | null): SignalItem[] {
  if (!sig) return [];
  // ลำดับ: วันงบ/XD ที่ใกล้ → ใกล้แนวรับ/ต้าน → กลับตัว → แนวโน้ม → วันงบที่ยังไกล · Stage เป็นป้ายแยก
  const out: SignalItem[] = [];
  const ev = sig.event;
  const evItem = (e: NonNullable<SigLike["event"]>): SignalItem => ({ key: "ev", icon: eventIcon(e), tone: "ev", text: e.text, title: `${e.text}${e.title ? ` · ${e.title}` : ""}` });
  // วันงบ/XD แสดงเฉพาะที่ใกล้ (ไม่เกิน 14 วัน) · ที่ไกลกว่านั้น (tone dim) ไม่แสดง
  if (ev && ev.tone !== "dim") out.push(evItem(ev));
  if (near === "support") out.push({ key: "sup", icon: "SUP", tone: "good", text: "ใกล้แนวรับ", title: "ราคาใกล้แนวรับ (จุดที่มักเด้งขึ้น)" });
  if (near === "resistance") out.push({ key: "res", icon: "RES", tone: "bad", text: "ใกล้แนวต้าน", title: "ราคาใกล้แนวต้าน (จุดที่มักติดลงมา)" });
  if (sig.rev) {
    const up = sig.rev.dir === "up", ok = sig.rev.kind === "confirmed";
    out.push({ key: "rev", icon: up ? "↗" : "↘", tone: ok ? (up ? "good" : "bad") : "mid", text: `${ok ? "" : "เริ่ม"}กลับตัว${up ? "ขึ้น" : "ลง"}${ok ? " ✓" : ""}`, title: sig.rev.verdict });
  }
  // แนวโน้มไม่โชว์ซ้ำเมื่อมีสัญญาณกลับตัวแล้ว
  if (sig.trend && !sig.rev) {
    const k = sig.trend;
    out.push({ key: "trend", icon: k === "up" ? "▲" : k === "down" ? "▼" : "↔", tone: k === "up" ? "good" : k === "down" ? "bad" : "mid", text: sig.trendLabel ?? "", title: `แนวโน้ม ${sig.trendLabel ?? ""}` });
  }
  return out;
}

/** อันแรกของรายการ (เข้ากันได้กับโค้ดเดิม) */
export function rowSignal(sig: SigLike | null | undefined, near: "support" | "resistance" | null): RowSignal | null {
  return signalList(sig, near)[0] ?? null;
}

/** ลูกศร/สามเหลี่ยมวาดเป็น SVG (ตัวอักษรลูกศรแต่ละฟอนต์ขนาด/ตำแหน่งไม่เท่ากัน → ไม่อยู่กลางวง) */
export const SIG_SVG: Record<string, { d: string; fill?: boolean }> = {
  "↗": { d: "M7 17 17 7M9 7h8v8" },
  "↘": { d: "M7 7l10 10M17 9v8H9" },
  "↔": { d: "M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4" },
  "▲": { d: "M12 6.5 18.5 17h-13z", fill: true },
  "▼": { d: "M12 17.5 5.5 7h13z", fill: true },
  // แนวรับ = พื้น + ลูกศรเด้งขึ้น · แนวต้าน = เพดาน + ลูกศรติดลง
  SUP: { d: "M4 19h16M12 15.5V5M8 9l4-4 4 4" },
  RES: { d: "M4 5h16M12 8.5V19M8 15l4 4 4-4" },
};

/** วันที่ (เลขวัน) ของเหตุการณ์ จากจำนวนวันที่เหลือ (เวลาไทย) */
export function eventDay(days: number | undefined, now = Date.now()): number | null {
  if (days == null || !Number.isFinite(days)) return null;
  return new Date(now + 7 * 3600_000 + days * 86_400_000).getUTCDate();
}
/** ไอคอนปฏิทินมีเลขวันในตัว: "cal:12" = วันประกาศงบ · "xd:12" = วันขึ้น XD */
function eventIcon(e: NonNullable<SigLike["event"]>): string {
  const d = eventDay(e.days);
  return `${e.kind === "xd" ? "xd" : "cal"}:${d ?? ""}`;
}
