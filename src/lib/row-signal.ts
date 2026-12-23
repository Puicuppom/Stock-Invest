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
  event?: { kind: string; tone: string; text: string; title?: string } | null;
  dipKind?: string | null; dipLabel?: string | null; dipShort?: string | null; dipDrawdown?: number | null;
  rev?: { kind: string; dir: "up" | "down"; verdict: string } | null;
  trend?: string | null; trendLabel?: string | null;
}

export interface SignalItem extends RowSignal { text: string }

const DIP_TEXT: Record<string, string> = { good: "ลดราคา", trap: "ระวังกับดัก", watch: "น่าจับตา", weak: "ลงลึก พื้นฐานอ่อน" };

/** รายการสัญญาณเรียงตามความสำคัญ — ใช้ชุดเดียวกันทุกหน้า:
 *  หน้าหุ้นโชว์ ไอคอน+คำ 3 อันแรก · แถวรายการ (Watchlist/ปรับพอร์ต) โชว์ไอคอนของ 3 อันแรกเดียวกัน */
export function signalList(sig: SigLike | null | undefined, near: "support" | "resistance" | null): SignalItem[] {
  if (!sig) return [];
  const out: SignalItem[] = [];
  const ev = sig.event;
  if (ev && ev.tone !== "dim") out.push({ key: "ev", icon: ev.kind === "earnings" ? "📅" : "💰", tone: "ev", text: ev.text, title: `${ev.text}${ev.title ? ` · ${ev.title}` : ""}` });
  if (near === "support") out.push({ key: "sup", icon: "🛡️", tone: "good", text: "ใกล้แนวรับ", title: "ราคาใกล้แนวรับ" });
  if (near === "resistance") out.push({ key: "res", icon: "🧱", tone: "bad", text: "ใกล้แนวต้าน", title: "ราคาใกล้แนวต้าน" });
  if (sig.dipKind && DIP_ICON[sig.dipKind]) out.push({ key: "dip", ...DIP_ICON[sig.dipKind], text: `${sig.dipShort ?? DIP_TEXT[sig.dipKind]}${sig.dipDrawdown != null ? ` ${sig.dipDrawdown.toFixed(0)}%` : ""}`, title: sig.dipLabel ?? "" });
  if (sig.rev) {
    const up = sig.rev.dir === "up", ok = sig.rev.kind === "confirmed";
    out.push({ key: "rev", icon: up ? "↗" : "↘", tone: ok ? (up ? "good" : "bad") : "mid", text: `${ok ? "" : "เริ่ม"}กลับตัว${up ? "ขึ้น" : "ลง"}${ok ? " ✓" : ""}`, title: sig.rev.verdict });
  }
  // แนวโน้มไม่โชว์ซ้ำเมื่อมีสัญญาณกลับตัวแล้ว (กลับตัวขึ้นมักเกิดตอนไซด์เวย์/ทำฐาน → สองอันดูขัดกัน)
  if (sig.trend && !sig.rev) {
    const k = sig.trend;
    out.push({ key: "trend", icon: k === "up" ? "▲" : k === "down" ? "▼" : "↔", tone: k === "up" ? "good" : k === "down" ? "bad" : "mid", text: sig.trendLabel ?? "", title: `แนวโน้ม ${sig.trendLabel ?? ""}` });
  }
  if (ev && ev.tone === "dim") out.push({ key: "ev", icon: ev.kind === "earnings" ? "📅" : "💰", tone: "ev", text: ev.text, title: `${ev.text}${ev.title ? ` · ${ev.title}` : ""}` });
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
};
