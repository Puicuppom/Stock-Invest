"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { fetchHot, readHot, savedHotMarket, HOT_FRESH_MS } from "@/lib/hot-cache";

/** อยู่หน้าอื่น → ตอนเครื่องว่างโหลดข่าวเด่นเตรียมไว้ (กดแท็บข่าวเด่นแล้วขึ้นทันที) */
export default function HotPrefetch() {
  const path = usePathname();
  useEffect(() => {
    if (path === "/screener") return;
    const run = () => {
      if (document.visibilityState !== "visible") return;
      const m = savedHotMarket(), d = readHot(m);
      if (!d || Date.now() - d.at > HOT_FRESH_MS) fetchHot(m).catch(() => {});
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    const t = window.setTimeout(() => { if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 5000 }); else run(); }, 4000);
    const iv = window.setInterval(run, HOT_FRESH_MS);
    return () => { window.clearTimeout(t); window.clearInterval(iv); };
  }, [path]);
  return null;
}
