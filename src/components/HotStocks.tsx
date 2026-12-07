"use client";
import { useEffect, useMemo, useState } from "react";
import { useNow, useStoredValue, writeStored } from "@/hooks/useClientStore";
import { useRouter } from "next/navigation";
import AppNavigation from "./AppNavigation";
import MarketStrip from "./MarketStrip";
import MacroCard, { type MacroStock } from "./MacroCard";
import { displaySymbol, normalizeInput } from "@/lib/symbol";
import type { WatchlistSignals } from "@/hooks/useSrWatchlistTags";
import StockLogo from "./StockLogo";
import { StarIcon } from "./Icons";
import { appToast, nowHHMM } from "@/lib/app-toast";
import { closedPauseMs, freshPrices, publishPrices, subscribePrices } from "@/lib/live-prices";
import { useWatchlist } from "@/hooks/useWatchlist";
import { fetchHot, hotKey, parseHot, readHot, HOT_FRESH_MS, type HotMarket } from "@/lib/hot-cache";

/** เวลาลงข่าว: บอกทั้งเวลาจริงและผ่านมานานเท่าไหร่ · ใหม่ (≤6 ชม.) / เก่า (>2 วัน) */
function newsWhen(sec: number): { text: string; full: string; cls: "new" | "old" | "" } | null {
  if (!(sec > 0)) return null;
  const t = new Date(sec * 1000), now = new Date();
  const mins = Math.max(0, Math.round((now.getTime() - t.getTime()) / 60000));
  const hm = t.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(t)) / 86400000);
  const ago = mins < 60 ? `${mins} นาทีที่แล้ว` : mins < 1440 ? `${Math.round(mins / 60)} ชม.ที่แล้ว` : `${Math.round(mins / 1440)} วันก่อน`;
  const when = days === 0 ? `วันนี้ ${hm}` : days === 1 ? `เมื่อวาน ${hm}` : t.toLocaleDateString("th-TH", { day: "numeric", month: "short" });
  const cls = mins <= 360 ? "new" : mins > 2880 ? "old" : "";
  // ป้ายสั้น ๆ ข้างตัวย่อ (ไม่ดันบรรทัด) · เวลาเต็ม + ผ่านมานานเท่าไหร่ อยู่ใน title
  return { text: mins < 60 ? ago : when, full: `${t.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" })} (${ago})`, cls };
}
const agoMin = (ms: number) => { const m = Math.max(0, Math.round((Date.now() - ms) / 60000)); return m < 1 ? "เมื่อสักครู่" : m < 60 ? `${m} นาทีที่แล้ว` : `${Math.round(m / 60)} ชม.ที่แล้ว`; };
const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** หุ้นเด่นวันนี้: กำลังเป็นข่าว / ขึ้นแรง / ลงแรง / ซื้อขายมาก · แตะดาวเพื่อเพิ่ม Watchlist */
export default function HotStocks() {
  const router = useRouter();
  const market: HotMarket = useStoredValue("hotMkt") === "TH" ? "TH" : "US";
  const pickMarket = (m: HotMarket) => writeStored("hotMkt", m);
  // ชุดที่จำไว้ในเครื่อง → ขึ้นทันที · fetchHot เขียนชุดใหม่ลงที่เดียวกัน → หน้านี้อัปเดตเอง
  const rawHot = useStoredValue(hotKey(market));
  const data = useMemo(() => parseHot(rawHot), [rawHot]);
  const [tab, setTab] = useState<string>("trend");
  const { items, addStock, removeStock, loaded } = useWatchlist();
  // เก่ากว่า 10 นาที (หรือยังไม่มี) → โหลดใหม่เงียบ ๆ ไม่ต้องรอหน้าว่าง
  const now = useNow(60_000);
  const stale = now != null && (!data || now - data.at >= HOT_FRESH_MS);
  const [tried, setTried] = useState<{ market: HotMarket; ok: boolean } | null>(null);
  useEffect(() => {
    if (!stale) return;
    let alive = true;
    const before = readHot(market);
    fetchHot(market).then(j => {
      // แจ้งเฉพาะตอนได้ชุดใหม่จริง (ไม่ใช่ชุดเดิมที่เซิร์ฟเวอร์จำไว้)
      if (alive && before && j.at > before.at) appToast(`✓ อัปเดตข่าวเด่นล่าสุด · ${nowHHMM()}`);
      if (alive) setTried({ market, ok: true });
    }, () => { if (alive) setTried({ market, ok: false }); });
    return () => { alive = false; };
  }, [market, stale]);
  const refreshing = stale && tried?.market !== market;
  const error = !data && tried?.market === market && !tried.ok ? "โหลดไม่สำเร็จ ลองใหม่อีกครั้ง" : null;
  const section = data?.sections.find(s => s.id === tab) ?? data?.sections[0];

  // ราคาสดของรายการที่เปิดดูอยู่: ทุก 5 วิ แหล่งเดียวกับ Watchlist (รายชื่อหุ้นเด่นยังจัดใหม่ทุก ~10 นาที)
  // เริ่มจากราคาล่าสุดที่หน้าอื่นดึงไว้ (ไม่เกิน 10 นาที) แล้วรับอัปเดตจากทุกหน้า
  const [live, setLive] = useState<Record<string, { price: number; changePercent: number }>>(() => freshPrices(10 * 60 * 1000));
  useEffect(() => subscribePrices(ch => setLive(prev => ({ ...prev, ...ch }))), []);
  const liveKey = section ? section.items.map(it => `${it.symbol}:${market}`).join(",") : "";
  useEffect(() => {
    if (!liveKey) return;
    let alive = true, inflight = false, pauseUntil = 0;
    const run = async () => {
      if (document.visibilityState !== "visible" || inflight || Date.now() < pauseUntil) return;
      inflight = true;
      try {
        const r = await fetch(`/api/quotes?items=${encodeURIComponent(liveKey)}`, { cache: "no-store" });
        const j = r.ok ? await r.json() : null;
        if (!alive) return;
        if (j?.quotes) { publishPrices(j.quotes); setLive(prev => ({ ...prev, ...j.quotes })); pauseUntil = Date.now() + closedPauseMs(j.quotes); }
        else pauseUntil = Date.now() + 30000;
      } catch { pauseUntil = Date.now() + 30000; }
      finally { inflight = false; }
    };
    run();
    const t = window.setInterval(run, 5000);
    const onVis = () => { if (document.visibilityState === "visible") run(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; window.clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [liveKey]);
  // วัน XD/งบของหุ้นใน Watchlist (ใช้ข้อมูลที่หน้า Watchlist เก็บไว้ล่าสุด)
  const rawSigs = useStoredValue("wlSignals:v1");
  const sigs = useMemo<WatchlistSignals>(() => { try { return JSON.parse(rawSigs || "{}") as WatchlistSignals; } catch { return {}; } }, [rawSigs]);
  const calStocks: MacroStock[] = items.map(it => { const id = `${it.symbol}::${it.market}`; return { id, symbol: displaySymbol(normalizeInput(it.symbol)), dates: sigs[id]?.dates ?? null }; });
  const inList = (sym: string) => items.some(i => i.symbol === sym && i.market === market);
  const toggle = (sym: string) => {
    if (!loaded) return;
    if (inList(sym)) { const it = items.find(i => i.symbol === sym && i.market === market); if (it) removeStock(`${it.symbol}::${it.market}`); }
    else addStock(sym, market);
  };

  return (
    <main className="app-shell hot">
      <AppNavigation active="screener" />
      <div className="hot-head">
        <h1>ข่าวเด่นวันนี้</h1>
        <span className="wl-search-mkt" role="group" aria-label="ตลาด">
          {(["US", "TH"] as const).map(m => <button key={m} type="button" aria-pressed={market === m} onClick={() => pickMarket(m)}>{m === "US" ? "USD" : "THB"}</button>)}
        </span>
      </div>
      <MarketStrip />
      <MacroCard stocks={calStocks} onOpen={id => router.push(`/?open=${encodeURIComponent(id)}`)} />
      {data && <div className="hot-tabs" role="tablist">
        {data.sections.map(s => <button key={s.id} type="button" role="tab" aria-selected={section?.id === s.id} className={section?.id === s.id ? "on" : ""} onClick={() => setTab(s.id)}>{s.title}</button>)}
      </div>}
      {error && <p className="hot-msg">{error}</p>}
      {!data && !error && <ul className="hot-list">{Array.from({ length: 6 }, (_, i) => <li key={i} className="hot-row"><i className="sk" style={{ display: "block", height: 52, borderRadius: 12, width: "100%" }} /></li>)}</ul>}
      {section && (
        <ul className="hot-list">
          {section.items.map(it => {
            const saved = inList(it.symbol);
            const lq = live[`${it.symbol}::${market}`];
            const price = lq?.price > 0 ? lq.price : it.price, pct = lq?.price > 0 ? lq.changePercent : it.changePercent;
            const up = pct >= 0;
            const w = it.news ? newsWhen(it.news.time) : null;
            return (
              <li key={it.symbol} className="hot-row">
                <a className="hot-main" href={`/?open=${encodeURIComponent(it.symbol)}::${market}`}>
                  <span className="wl-logo hot-logo"><span className="wl-logo-text">{it.symbol.slice(0, 4)}</span><StockLogo symbol={market === "TH" ? `${it.symbol}.BK` : it.symbol} size={36} className="wl-logo-img" /></span>
                  <span className="hot-name"><b>{it.symbol}{w && <time className={`hot-when ${w.cls}`} dateTime={new Date(it.news!.time * 1000).toISOString()} title={`ลงข่าว ${w.full}`}>{w.cls === "new" ? "ใหม่ · " : w.cls === "old" ? "เก่า · " : ""}{w.text}</time>}</b><small>{it.name}</small></span>
                  <span className="hot-price"><b>{market === "TH" ? "฿" : "$"}{fmt(price)}</b><em className={up ? "up" : "down"}>{up ? "+" : ""}{pct.toFixed(2)}%</em></span>
                </a>
                <button type="button" className={`star-btn hot-star${saved ? " on" : ""}`} aria-pressed={saved} aria-label={saved ? "เอาออกจาก Watchlist" : "เพิ่ม Watchlist"} onClick={() => toggle(it.symbol)}><StarIcon filled={saved} size={20} /></button>
                {it.news && (() => {
                  return <a className={`hot-news${w?.cls === "old" ? " is-old" : ""}`} href={it.news.link} target="_blank" rel="noopener noreferrer" title={`${it.news.title}${w ? ` · ลงข่าว ${w.full}` : ""}${it.news.publisher ? ` · ${it.news.publisher}` : ""}`} lang={it.news.titleTh ? "th" : "en"}>
                    {it.news.titleTh || it.news.title}
                  </a>;
                })()}
              </li>
            );
          })}
        </ul>
      )}
      <p className="hot-foot">{data ? `รายชื่อหุ้นเด่นอัปเดต ${new Date(data.at).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })} (${agoMin(data.at)})${refreshing ? " · กำลังโหลดชุดใหม่…" : ""} · ` : ""}{market === "US" ? "เฉพาะบริษัทใหญ่ ≥ 1 หมื่นล้าน USD" : "เฉพาะบริษัท ≥ 1 หมื่นล้านบาท"}</p>
    </main>
  );
}
