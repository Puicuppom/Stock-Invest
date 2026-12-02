"use client";
import { useMemo } from "react";
import { useWatchlist } from "@/hooks/useWatchlist";
import { useSrMode } from "@/hooks/useSrMode";
import { useSrTagSettings } from "@/hooks/useSrTagSettings";
import { useSrWatchlistTags } from "@/hooks/useSrWatchlistTags";
import { useTodayView } from "@/hooks/useTodayView";
import { watchlistId } from "@/lib/watchlist-id";

/** หน้าปรับพอร์ต: คำนวณ "วันนี้ทำอะไรดี" ด้วยสูตรเดียวกับหน้า Watchlist แล้วส่งเข้า iframe */
export default function TodayPublisher() {
  const { items, loaded } = useWatchlist();
  const { mode: srMode } = useSrMode();
  const { settings, loaded: tagLoaded } = useSrTagSettings();
  const { tags, signals, quotes } = useSrWatchlistTags({ items, loaded: loaded && tagLoaded, tolerancePercent: settings.tolerancePercent, srMode, quotePollMs: 30_000 });
  // ราคาสดหลักมาจากหน้าปรับพอร์ต (iframe) ผ่านราคากลางอยู่แล้ว → ที่นี่ดึงช้า ๆ พอ
  const watchIds = useMemo(() => items.map(watchlistId), [items]);
  useTodayView({ signals, tags, quotes, watchIds });
  return null;
}
