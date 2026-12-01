"use client";
import { useEffect, useMemo, useState } from "react";
import type { WatchlistSignals, WatchlistSrTags, WatchlistQuotes } from "@/hooks/useSrWatchlistTags";
import { getCachedStock } from "@/hooks/useSrWatchlistTags";
import { buildTodayPlan, readPortfolio, type TodayItem } from "@/lib/today-actions";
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
    return toView(plan, tranchesOf);
  }, [pf, signals, tags, quotes, watchIds]);
  useEffect(() => { if (view) publishTodayView(view); }, [view]);
  return view;
}
