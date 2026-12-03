"use client";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useNow } from "@/hooks/useClientStore";
import type { WatchlistSignals, WatchlistSrTags, WatchlistQuotes } from "@/hooks/useSrWatchlistTags";
import { getCachedStock } from "@/hooks/useSrWatchlistTags";
import { buildTodayPlan, readAllPortfolios, heldIds, assetValueUsd, type TodayItem, type TodayPlan } from "@/lib/today-actions";
import { buildGlance } from "@/lib/today-glance";
import { getPrices, priceKey } from "@/lib/live-prices";
import { buildBuyPlan } from "@/lib/buy-plan";
import { completedCandles } from "@/lib/screener";
import { publishTodayView, toView, type TodayView } from "@/lib/today-view";

let pfVersion = 0;
function subscribePortfolios(cb: () => void) {
  pfVersion++; cb();   // เริ่มฟัง → อ่านพอร์ตใหม่ (อาจถูกแก้ตอนอยู่หน้าอื่น)
  const onStore = (e: StorageEvent) => { if (!e.key || /myPortfolio|rbActivePortfolio|rbPortfolioIndex/.test(e.key)) { pfVersion++; cb(); } };
  window.addEventListener("storage", onStore);
  return () => window.removeEventListener("storage", onStore);
}

/** คำนวณ "วันนี้ทำอะไรดี" + ไม้ซื้อ แล้วส่งให้ทุกหน้า (ข้อมูลชุดเดียวกัน) */
export function useTodayView({ signals, tags, quotes, watchIds }: {
  signals: WatchlistSignals; tags: WatchlistSrTags; quotes: WatchlistQuotes; watchIds: string[];
}): TodayView | null {
  // พอร์ตในเครื่อง: อ่านใหม่เมื่อหน้าปรับพอร์ต (หรือแท็บอื่น) แก้ · ฝั่งเซิร์ฟเวอร์ = ยังไม่มี
  const pfVer = useSyncExternalStore(subscribePortfolios, () => pfVersion, () => -1);
  const pfs = useMemo(() => (pfVer < 0 ? [] : readAllPortfolios()), [pfVer]);
  // ประกาศถัดไปเปลี่ยนช้า → ใช้เวลาปัดเป็นชั่วโมง (ไม่คำนวณใหม่ทุกนาที)
  const now = useNow(5 * 60_000);
  const hour = now == null ? 0 : Math.floor(now / 3600_000) * 3600_000;
  const view = useMemo(() => {
    if (!pfs.length) return null;
    const shared = getPrices();
    const price = (id: string) => quotes[id]?.price ?? shared[priceKey(id)]?.price ?? signals[id]?.price ?? null;
    // รวมทุกพอร์ต: แต่ละเรื่องติดชื่อพอร์ตไว้ · น่าจับตา = หุ้นที่ไม่มีในพอร์ตไหนเลย
    const held = new Set(pfs.flatMap(p => heldIds(p)));
    const plans = pfs.map(p => ({ p, plan: buildTodayPlan(p, price, signals, tags, watchIds) })).filter((x): x is { p: typeof pfs[number]; plan: TodayPlan } => !!x.plan);
    if (!plans.length) return null;
    const multi = plans.length > 1;
    const tag = (p: typeof pfs[number]) => (it: TodayItem) => ({ ...it, pf: { id: p.id, name: p.name } });
    const plan: TodayPlan = {
      pfName: multi ? `${plans.length} พอร์ต` : plans[0].plan.pfName,
      buy: plans.flatMap(x => x.plan.buy.map(tag(x.p))), trim: plans.flatMap(x => x.plan.trim.map(tag(x.p))), review: plans.flatMap(x => x.plan.review.map(tag(x.p))),
      hold: plans.reduce((s, x) => s + x.plan.hold, 0),
      watch: plans[0].plan.watch.filter(it => !held.has(it.id)),
      total: plans.reduce((s, x) => s + x.plan.total, 0),
    };
    const tranchesOf = (it: TodayItem) => {
      const d = getCachedStock(it.id), p = price(it.id) ?? d?.lastClose;
      // หุ้นไทย: ราคาเป็นบาท แต่งบเป็นดอลลาร์ → ไม่แตกไม้ (กันจำนวนหุ้นผิด)
      if (!d || !p || !it.amount || it.id.endsWith("::TH")) return null;
      return buildBuyPlan(it.amount, p, completedCandles(d))?.tranches.map(t => ({ n: t.n, price: t.price, now: t.now, amount: t.amount })) ?? null;
    };
    const pct = (id: string) => quotes[id]?.changePercent ?? shared[priceKey(id)]?.changePercent ?? signals[id]?.changePercent ?? null;
    const glance = buildGlance([...held], watchIds, signals, id => { const v = pct(id); return v == null ? null : Math.round(v * 10) / 10; }, hour);
    // % ทั้งพอร์ตวันนี้ (ถ่วงตามมูลค่า) → ใช้เล่นแอนิเมชันวันขึ้น/ลงแรง
    let val = 0, chg = 0;
    for (const p of pfs) for (const a of p.assets) {
      const ids = heldIds({ assets: [a] });
      if (!ids.length) continue;
      const v = assetValueUsd(a, price), c = pct(ids[0]);
      if (v > 0 && c != null && Number.isFinite(c)) { val += v; chg += v * c; }
    }
    const allTotal = plans.reduce((s, x) => s + x.plan.total, 0);
    glance.dayPct = allTotal > 0 && val > 0 ? Math.round((chg / allTotal) * 100) / 100 : null;
    return toView(plan, tranchesOf, glance);
  }, [pfs, signals, tags, quotes, watchIds, hour]);
  useEffect(() => { if (view) publishTodayView(view); }, [view]);
  return view;
}
