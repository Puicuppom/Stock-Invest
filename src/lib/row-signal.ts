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
  dipKind?: string | null; dipLabel?: string | null; dipShort?: string | null;
  rev?: { kind: string; dir: "up" | "down"; verdict: string } | null;
}

/** ไอคอนสัญญาณ 1 อันของแถว (ใช้เหมือนกันทุกหน้า): งบ/ปันผล → แนวรับ/ต้าน → ลดราคา → กลับตัวยืนยัน */
export function rowSignal(sig: SigLike | null | undefined, near: "support" | "resistance" | null): RowSignal | null {
  if (!sig) return null;
  if (sig.event && sig.event.tone !== "dim") return { key: "ev", icon: sig.event.kind === "earnings" ? "📅" : "💰", tone: "ev", title: `${sig.event.text}${sig.event.title ? ` · ${sig.event.title}` : ""}` };
  if (near === "support") return { key: "sup", icon: "🛡️", tone: "good", title: "ใกล้แนวรับ" };
  if (near === "resistance") return { key: "res", icon: "🧱", tone: "bad", title: "ใกล้แนวต้าน" };
  if (sig.dipKind && DIP_ICON[sig.dipKind]) return { key: "dip", ...DIP_ICON[sig.dipKind], title: sig.dipLabel ?? sig.dipShort ?? "" };
  if (sig.rev?.kind === "confirmed") return { key: "rev", icon: sig.rev.dir === "up" ? "↗" : "↘", tone: sig.rev.dir === "up" ? "good" : "bad", title: sig.rev.verdict };
  return null;
}
