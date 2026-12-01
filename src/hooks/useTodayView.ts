"use client";
import { useEffect, useMemo, useState } from "react";
import type { WatchlistSignals, WatchlistSrTags, WatchlistQuotes } from "@/hooks/useSrWatchlistTags";
import { getCachedStock } from "@/hooks/useSrWatchlistTags";
import { buildTodayPlan, readPortfolio, heldIds, type TodayItem } from "@/lib/today-actions";
import { buildGlance } from "@/lib/today-glance";
import { getPrices, priceKey } from "@/lib/live-prices";
import { buildBuyPlan } from "@/lib/buy-plan";
import { completedCandles } from "@/lib/screener";
import { publishTodayView, toView, type TodayView } from "@/lib/today-view";

/** คำนวณ "วันนี้ทำอะไรดี" + ไม้ซื้อ แล้วส่งให้ทุกหน้า (ข้อมูลชุดเดียวกัน) */
export function useTodayView({ signals, tags, quotes, watchIds }: {
  signals: WatchlistSignals; tags: WatchlistSrTags; quotes: WatchlistQuotes; watchIds: string[];
}): TodayView | null {
  const [pf, setPf] = useState<ReturnType<typeof readPortfolio>>(null);
  useEffect(() => {
    setPf(readPortfolio());
    const onStore = (e: StorageEvent) => { if (!e.key || /myPortfolio|rbActivePortfolio|rbPortfolioIndex/.test(e.key)) setPf(readPortfolio()); };
    window.addEventListener("storage", onStore);
    return () => window.removeEventListener("storage", onStore);
  }, []);
  const view = useMemo(() => {
    if (!pf) return null;
    const shared = getPrices();
    const price = (id: string) => quotes[id]?.price ?? shared[priceKey(id)]?.price ?? signals[id]?.price ?? null;
    const plan = buildTodayPlan(pf, price, signals, tags, watchIds);
    if (!plan) return null;
    const tranchesOf = (it: TodayItem) => {
      const d = getCachedStock(it.id), p = price(it.id) ?? d?.lastClose;
      if (!d || !p || !it.amount) return null;
      return buildBuyPlan(it.amount, p, completedCandles(d))?.tranches.map(t => ({ n: t.n, price: t.price, now: t.now, amount: t.amount })) ?? null;
    };
    const pct = (id: string) => quotes[id]?.changePercent ?? shared[priceKey(id)]?.changePercent ?? signals[id]?.changePercent ?? null;
    // ชั่วโมงละรอบพอ (ประกาศถัดไปเปลี่ยนช้า) · ไม่ใส่ Date.now() ตรง ๆ กันส่งซ้ำทุกครั้ง
    const glance = buildGlance(heldIds(pf), watchIds, signals, id => { const v = pct(id); return v == null ? null : Math.round(v * 10) / 10; }, Math.floor(Date.now() / 3600_000) * 3600_000);
    return toView(plan, tranchesOf, glance);
  }, [pf, signals, tags, quotes, watchIds]);
  useEffect(() => { if (view) publishTodayView(view); }, [view]);
  return view;
}
