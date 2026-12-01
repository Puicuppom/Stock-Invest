/* มุมมอง "วันนี้ทำอะไรดี" แบบพร้อมแสดง (รวมไม้ซื้อแล้ว) → ส่งให้ทุกหน้าใช้ชุดเดียวกัน
 * หน้า Watchlist (React) และหน้าปรับพอร์ต (iframe vanilla) อ่านจาก localStorage `todayPlan:v1` + BroadcastChannel */
import type { TodayItem, TodayPlan } from "./today-actions";
import type { TodayGlance } from "./today-glance";

export interface TodayTranche { n: number; price: number; now: boolean; amount: number }
export interface TodayViewItem extends TodayItem { tranches?: TodayTranche[] | null }
export interface TodayView {
  pfName: string; buy: TodayViewItem[]; trim: TodayViewItem[]; review: TodayViewItem[]; hold: number; watch: TodayViewItem[]; at: number;
  glance?: TodayGlance | null;
}

export const TODAY_KEY = "todayPlan:v1";
const CHANNEL = "investpui-today";

export function toView(plan: TodayPlan, tranchesOf: (it: TodayItem) => TodayTranche[] | null, glance: TodayGlance | null = null): TodayView {
  return {
    pfName: plan.pfName,
    buy: plan.buy.map(it => ({ ...it, tranches: tranchesOf(it) })),
    trim: plan.trim, review: plan.review, hold: plan.hold, watch: plan.watch, at: Date.now(), glance,
  };
}

let last = "";
let bc: BroadcastChannel | null = null;
/** ส่งต่อเมื่อเนื้อหาเปลี่ยนจริง (ไม่นับเวลา) */
export function publishTodayView(v: TodayView | null) {
  const sig = JSON.stringify(v ? { ...v, at: 0 } : null);
  if (sig === last) return;
  last = sig;
  try { if (v) localStorage.setItem(TODAY_KEY, JSON.stringify(v)); else localStorage.removeItem(TODAY_KEY); } catch { /* ignore */ }
  try { bc ??= new BroadcastChannel(CHANNEL); bc.postMessage(v); } catch { /* ignore */ }
}
