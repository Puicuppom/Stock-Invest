"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { noSubscribe, useStoredValue, writeStored } from "@/hooks/useClientStore";
import { StarIcon } from "./Icons";
import AddStockFab from "@/components/AddStockFab";
import AppNavigation from "@/components/AppNavigation";
import StockDashboard from "@/components/StockDashboard";
import CompanyCard from "./CompanyCard";
import FundamentalMetrics from "./FundamentalMetrics";
import FundSummary from "./FundSummary";
import DeepCards from "./DeepCards";
import EtfCard from "./EtfCard";
import SignalSummary from "@/components/SignalSummary";
import ScoreCard from "@/components/ScoreCard";
import StageCard from "@/components/StageCard";
import CandlePatternCard from "@/components/CandlePatternCard";
import { findCandlePatterns } from "@/lib/candle-patterns";
import { unpackStock } from "@/lib/candle-pack";
import { stageNow } from "@/lib/stage";
import BacktestCard from "@/components/BacktestCard";
import BuyPlanCard from "@/components/BuyPlanCard";
import DcaTimingCard from "@/components/DcaTimingCard";
import { dcaTiming } from "@/lib/dca-timing";
import { backtestSignals } from "@/lib/backtest";
import { scoreGroups, stockScore } from "@/lib/stock-score";
import dynamic from "next/dynamic";
// กราฟ (lightweight-charts ~150 KB) โหลดเฉพาะตอนเปิดแท็บกราฟ · หน้า Watchlist/ภาพรวมไม่ต้องโหลด
const StockChart = dynamic(() => import("@/components/StockChart"), { ssr: false, loading: () => <div className="chart-loading-ph" style={{ height: 360 }} /> });
import WatchlistList from "@/components/WatchlistList";
import { useSrTagSettings } from "@/hooks/useSrTagSettings";
import { reversalTag } from "@/lib/reversal";
import { chipSignalOf, getCachedStock, putCachedStock, useSrWatchlistTags, type WatchlistSrTags } from "@/hooks/useSrWatchlistTags";
import { useWatchlist } from "@/hooks/useWatchlist";
import { useSrMode } from "@/hooks/useSrMode";
import { closedPauseMs, getPrices, priceKey, publishPrices, subscribePrices } from "@/lib/live-prices";
import { findSrHits } from "@/lib/sr-levels";
import { computeTradePlan } from "@/lib/trade-plan";

/** ข้อมูลเต็มของหุ้นที่เพิ่งโหลด (ทั้งเซสชัน) → สลับแท็บกลับมาไม่ต้องโหลดซ้ำทันที · กันยิงซ้อนตัวเดียวกัน */
const fullAt = new Map<string, number>();
const NO_TAGS: WatchlistSrTags = {};
const fullInflight = new Map<string, Promise<{ ok: boolean; json: StockData & { error?: string } }>>();
const FULL_FRESH_MS = 60_000;
import { analyzeTrend } from "@/lib/trend";
import { atrSeries } from "@/lib/indicators";
import { completedCandles } from "@/lib/screener";
import { displaySymbol, normalizeInput } from "@/lib/symbol";
import { marketLabel, stockDataMatchesItem, watchlistId } from "@/lib/watchlist-id";
import type { StockData, WatchlistItem } from "@/lib/types";

export default function StockApp() {
  const {
    items,
    selectedItem,
    setSelected,
    addStock,
    removeStock,
    reorderStock,
    loaded,
    syncStatus,
    held,
  } = useWatchlist();

  const { mode: srMode, setMode: setSrMode } = useSrMode();
  const {
    settings: tagSettings,
    loaded: tagSettingsLoaded,
    setTolerance: setTagTolerance,
    toleranceOptions,
  } = useSrTagSettings();

  const { tags: watchlistTags, signals: watchlistSignals, quotes: watchlistQuotes, refresh: refreshWatchlist, refreshing: watchlistRefreshing, updatedAt: watchlistUpdatedAt } = useSrWatchlistTags({
    items,
    loaded: loaded && tagSettingsLoaded,
    tolerancePercent: tagSettings.tolerancePercent,
    srMode,
  });

  const [data, setData] = useState<StockData | null>(null);
  // กดรีเฟรชเองอยู่ · โหลดครั้งแรกไม่ใช้ state นี้ (คิดจาก "ยังไม่มีข้อมูลและยังไม่ error" ด้านล่าง)
  const [manualBusy, setManualBusy] = useState(false);
  const [loadError, setLoadError] = useState<{ id: string; msg: string } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [toastError, setToastError] = useState(false);
  // แท็บหน้าวิเคราะห์: ภาพรวม (ควรทำอะไร) · กราฟ (เทคนิค) · พื้นฐาน (บริษัท)
  const savedTab = useStoredValue("detailTab");
  // 3 แท็บ: ภาพรวม (ควรทำอะไร + พื้นฐาน) · กราฟ (เทคนิค) · แผนซื้อ (ไม้/DCA/ย้อนหลัง) — ค่าเก่า "fund" → ภาพรวม
  const tab: "overview" | "chart" | "plan" = savedTab === "chart" || savedTab === "plan" ? savedTab : "overview";
  const pickTab = useCallback((t: string) => writeStored("detailTab", t === "chart" || t === "plan" ? t : "overview"), []);
  /** แตะหัวข้อคะแนน → เลื่อนไปส่วนที่อธิบาย + กระพริบขอบ */
  const jumpTo = useCallback((part: string) => {
    // หมวด (เทคนิค/พื้นฐาน) → หัวข้อหมวด · หัวข้อย่อย → การ์ดที่อธิบาย (พื้นฐานเปิดส่วนพับให้)
    const target = ({ tech: "sec-signal", trend: "sec-signal", holder: "sec-signal", value: "sec-fund", analyst: "sec-fund", biz: "sec-fund", fund: "sec-fundsum" } as Record<string, string>)[part];
    const el = target ? document.getElementById(target) : null;
    if (!el) return;
    if (el instanceof HTMLDetailsElement) el.open = true;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.classList.remove("sec-flash"); void el.offsetWidth; el.classList.add("sec-flash");
  }, []);
  useEffect(() => {
    const onTab = (e: Event) => pickTab((e as CustomEvent).detail);
    window.addEventListener("investpui:tab", onTab);
    return () => window.removeEventListener("investpui:tab", onTab);
  }, [pickTab]);
  // หน้าแรก = รายการหุ้นแบบ Dime · แตะหุ้น = หน้าวิเคราะห์ (ปุ่มย้อนกลับของเบราว์เซอร์กลับมารายการได้)
  // เปิดจากลิงก์ /?s=SYMBOL::MARKET = เริ่มที่หน้าวิเคราะห์ (ฝั่งเซิร์ฟเวอร์ไม่รู้ URL → เริ่มที่รายการก่อน)
  const urlDetail = useSyncExternalStore(noSubscribe, () => !!new URLSearchParams(window.location.search).get("s"), () => false);
  const [viewState, setView] = useState<"list" | "detail" | null>(null);
  const view = viewState ?? (urlDetail ? "detail" : "list");
  useEffect(() => {
    const onPop = () => setView(window.history.state?.investpuiDetail ? "detail" : "list");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  // ค้นหาหุ้นที่ยังไม่อยู่ใน Watchlist: เปิดดูได้ก่อน ค่อยกดเพิ่ม
  const [previewItem, setPreviewItem] = useState<WatchlistItem | null>(null);
  const activeItem = previewItem ?? selectedItem;
  const openStock = useCallback((id: string) => {
    setPreviewItem(null);
    setSelected(id);
    setView("detail");
    window.history.pushState({ investpuiDetail: true }, "");
    window.scrollTo(0, 0);
  }, [setSelected]);
  /** สลับไปหน้าวิเคราะห์ของหุ้นที่ค้นหา (เฉพาะ state · ไม่แตะประวัติเบราว์เซอร์) → true = เปิดได้ */
  const showSearched = (symbol: string, market: "TH" | "US") => {
    const normalized = normalizeInput(symbol).replace(/\.BK$/, "");
    if (!normalized) return false;
    const id = watchlistId({ symbol: normalized, market });
    if (items.some(item => watchlistId(item) === id)) { setPreviewItem(null); setSelected(id); }
    else setPreviewItem({ symbol: normalized, market });
    setView("detail");
    return true;
  };
  const openSearch = (symbol: string, market: "TH" | "US") => {
    if (!showSearched(symbol, market)) return;
    window.history.pushState({ investpuiDetail: true }, "");
    window.scrollTo(0, 0);
  };
  // เปิดจากหน้าหุ้นเด่น/ปรับพอร์ต: /?open=SYMBOL::US → เปิดทันทีตอนรายการพร้อม (ปรับระหว่างเรนเดอร์) แล้วค่อยล้าง URL
  const urlOpen = useSyncExternalStore(noSubscribe, () => new URLSearchParams(window.location.search).get("open"), () => null);
  const [linkOpened, setLinkOpened] = useState<"no" | "yes" | "none">("no");
  if (loaded && linkOpened === "no") {
    const [sym, mkt] = (urlOpen ?? "").split("::");
    setLinkOpened(sym && showSearched(sym, mkt === "TH" ? "TH" : "US") ? "yes" : "none");
  }
  useEffect(() => {
    if (linkOpened !== "yes") return;
    window.history.replaceState(null, "", window.location.pathname);
    window.history.pushState({ investpuiDetail: true }, "");
    window.scrollTo(0, 0);
  }, [linkOpened]);
  const backToList = useCallback(() => {
    if (window.history.state?.investpuiDetail) window.history.back();
    else setView("list");
    window.scrollTo(0, 0);
  }, []);

  // ราคาสดในหน้าหุ้น: ดึงทุก 5 วิ จากแหล่งเดียวกับ Watchlist (ข้อมูลวิเคราะห์ยังใช้ชุดเต็มด้านล่าง)
  type LiveQ = { id: string; price: number; changePercent: number; ext: StockData["extended"] };
  const [liveQ, setLiveQ] = useState<LiveQ | null>(null);
  useEffect(() => {
    if (view !== "detail" || !activeItem) return;
    const id = watchlistId(activeItem);
    let alive = true, inflight = false, pauseUntil = 0;
    // ราคากลางทั้งเว็บ: เปิดหน้ามาใช้ราคาล่าสุดที่หน้าอื่นดึงไว้ทันที และรับอัปเดตจากทุกหน้า
    const take = (v?: { price: number; changePercent: number; ext?: StockData["extended"] | null; at: number }) => {
      if (v && v.price > 0 && Date.now() - v.at < 10 * 60 * 1000) setLiveQ({ id, price: v.price, changePercent: v.changePercent ?? 0, ext: v.ext ?? null });
    };
    take(getPrices()[priceKey(id)]);
    const unsub = subscribePrices(ch => take(ch[priceKey(id)]));
    const run = async () => {
      if (document.visibilityState !== "visible" || inflight || Date.now() < pauseUntil) return;
      inflight = true;
      try {
        const r = await fetch(`/api/quotes?items=${encodeURIComponent(activeItem.symbol)}:${activeItem.market}`, { cache: "no-store" });
        const j = r.ok ? await r.json() : null;
        const q = j?.quotes?.[id] ?? j?.quotes?.[id.toUpperCase()];
        if (!alive) return;
        if (q && q.price > 0) { publishPrices({ [id]: q }); setLiveQ({ id, price: q.price, changePercent: q.changePercent ?? 0, ext: q.ext ?? null }); pauseUntil = Date.now() + closedPauseMs({ q }); }
        else if (!r.ok) pauseUntil = Date.now() + 30000;
      } catch { pauseUntil = Date.now() + 30000; }
      finally { inflight = false; }
    };
    run();
    const t = window.setInterval(run, 5000);
    const onVis = () => { if (document.visibilityState === "visible") run(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; unsub(); window.clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [view, activeItem]);
  const live = liveQ && view === "detail" && activeItem && liveQ.id === watchlistId(activeItem) ? liveQ : null;
  const rawData =
    activeItem && data && stockDataMatchesItem(data, activeItem) ? data : null;
  // ทุกตัวเลขในหน้า (หัว, จุดซื้อ/ขาย, ทุนส่วนใหญ่, แนวรับ/ต้าน) ใช้ราคาสดชุดเดียวกับ Watchlist
  const selectedData = useMemo(() => {
    if (!rawData || !live) return rawData;
    const change = live.price - live.price / (1 + live.changePercent / 100);
    return { ...rawData, lastClose: live.price, change, changePercent: live.changePercent, extended: live.ext ?? rawData.extended };
  }, [rawData, live]);

  const currentHits = useMemo(() => {
    if (!selectedData) return [];
    return findSrHits(
      selectedData.pivot,
      selectedData.zones,
      selectedData.lastClose,
      srMode,
      tagSettings.tolerancePercent
    );
  }, [selectedData, srMode, tagSettings.tolerancePercent]);

  const nearResistance = currentHits.some((hit) => hit.kind === "resistance");
  const nearSupport = currentHits.some((hit) => hit.kind === "support");

  const tradePlan = useMemo(() => {
    if (!selectedData) return null;
    return computeTradePlan(
      selectedData.pivot,
      selectedData.zones,
      selectedData.lastClose,
      srMode,
      tagSettings.tolerancePercent,
      selectedData.fairValue,
      false, // ไม่ใช้ราคายุติธรรมเป็นเป้าแล้ว
      atrSeries(completedCandles(selectedData)).at(-1) ?? null
    );
  }, [selectedData, srMode, tagSettings.tolerancePercent]);

  const trend = useMemo(() => (selectedData ? analyzeTrend(selectedData) : null), [selectedData]);
  const score = useMemo(() => (selectedData ? stockScore(selectedData) : null), [selectedData]);
  const groups = useMemo(() => (score ? scoreGroups(score) : null), [score]);
  // ผลย้อนหลังใช้แค่กราฟปิดแล้ว → คิดใหม่เฉพาะตอนข้อมูลชุดใหม่มา ไม่ใช่ทุก 5 วิ
  const [btState, setBtState] = useState<{ sym: string; r: ReturnType<typeof backtestSignals> } | null>(null);
  useEffect(() => {
    if (!rawData) return;
    // คำนวณหลังหน้าแสดงเสร็จ (~0.2 วิ) ไม่ให้หน้าสะดุดตอนเปิด · รีเฟรช 3 นาทีไม่ทำให้การ์ดกระพริบ
    const sym = rawData.resolvedSymbol;
    const t = window.setTimeout(() => setBtState({ sym, r: backtestSignals(completedCandles(rawData)) }), 400);
    return () => window.clearTimeout(t);
  }, [rawData]);
  const backtest = btState && rawData && btState.sym === rawData.resolvedSymbol ? btState.r : null;
  const doneCandles = useMemo(() => (rawData ? completedCandles(rawData) : []), [rawData]);
  const stage = useMemo(() => (doneCandles.length ? stageNow(doneCandles) : null), [doneCandles]);
  const candlePats = useMemo(() => (selectedData ? findCandlePatterns(selectedData) : []), [selectedData]);
  const dca = useMemo(() => (doneCandles.length ? dcaTiming(doneCandles) : null), [doneCandles]);
  const curSign = selectedData?.market === "TH" ? "฿" : "$";
  const fmtMoney = useCallback((n: number) => `${curSign}${n.toFixed(2)}`, [curSign]);

  // แท็กแนวรับ/ต้านของหุ้นที่เปิดดู (ราคาสด) จำไว้ทับค่าของ Watchlist · เปลี่ยนโหมด/ระยะ = เริ่มใหม่
  // ปรับระหว่างเรนเดอร์: เปลี่ยนเฉพาะตอนผลต่างจากเดิม จึงไม่วน
  const tagSig = `${srMode}|${tagSettings.tolerancePercent}`;
  const [liveTags, setLiveTags] = useState<{ sig: string; cache: WatchlistSrTags }>({ sig: tagSig, cache: {} });
  let liveTagCache = liveTags.sig === tagSig ? liveTags.cache : NO_TAGS;
  if (activeItem && selectedData) {
    const id = watchlistId(activeItem);
    const prevHits = liveTagCache[id];
    const same = (prevHits?.length ?? 0) === currentHits.length && currentHits.every((hit, i) => prevHits?.[i]?.kind === hit.kind && prevHits?.[i]?.level.price === hit.level.price);
    if (!same) {
      const next = { ...liveTagCache };
      if (currentHits.length) next[id] = currentHits; else delete next[id];
      liveTagCache = next;
    }
  }
  if (liveTags.sig !== tagSig || liveTags.cache !== liveTagCache) setLiveTags({ sig: tagSig, cache: liveTagCache });

  const mergedWatchlistTags = useMemo(() => {
    const merged = { ...watchlistTags };
    for (const [id, hits] of Object.entries(liveTagCache)) {
      if (hits.length === 0) delete merged[id];
      else merged[id] = hits;
    }
    return merged;
  }, [watchlistTags, liveTagCache]);

  // หุ้นที่เปิดดูอยู่ใช้ข้อมูลล่าสุดเสมอ
  const mergedSignals = useMemo(() => {
    if (!activeItem || !selectedData) return watchlistSignals;
    return { ...watchlistSignals, [watchlistId(activeItem)]: chipSignalOf(selectedData) };
  }, [watchlistSignals, activeItem, selectedData]);

  const handleAddStock = useCallback(
    (symbol: string, market: "TH" | "US") => {
      const normalized = normalizeInput(symbol);
      if (!normalized) return false;

      const exists = items.some(
        (item) => watchlistId(item) === watchlistId({ symbol: normalized, market })
      );
      const ok = addStock(symbol, market);
      if (!ok) return false;

      window.scrollTo({ top: 0, behavior: "smooth" });
      setToastError(false);
      setToast(
        exists
          ? `เลือก ${normalized} (${marketLabel(market)}) แล้ว`
          : `เพิ่ม ${normalized} (${marketLabel(market)}) แล้ว`
      );
      return true;
    },
    [addStock, items]
  );

  // ดาว: อยู่แล้ว → เอาออก · ยังไม่อยู่ → เพิ่ม (ถ้าเปิดหน้าหุ้นตัวนั้นอยู่ ให้อยู่หน้าเดิมต่อ)
  const toggleWatch = useCallback((symbol: string, market: "TH" | "US") => {
    const normalized = normalizeInput(symbol).replace(/\.BK$/, "");
    if (!normalized) return;
    const id = watchlistId({ symbol: normalized, market });
    if (items.some(item => watchlistId(item) === id)) {
      if (activeItem && watchlistId(activeItem) === id) setPreviewItem({ symbol: normalized, market });
      removeStock(id);
      setToastError(false);
      setToast(`เอา ${normalized} ออกจาก Watchlist แล้ว`);
    } else if (handleAddStock(normalized, market) && previewItem && watchlistId(previewItem) === id) {
      setPreviewItem(null);
    }
  }, [items, activeItem, previewItem, removeStock, handleAddStock]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast("");
      setToastError(false);
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // กันข้อมูลหุ้นตัวก่อนที่โหลดเสร็จทีหลังมาทับ (เปิดจากลิงก์/สลับหุ้นเร็ว ๆ แล้วหน้าว่าง)
  const currentReq = useRef("");
  const fetchStock = useCallback(
    (manual = false, silent = false): Promise<void> => {
      if (!activeItem) return Promise.resolve();
      const item = activeItem;
      const reqId = watchlistId(item);
      currentReq.current = reqId;
      const stale = () => currentReq.current !== reqId;
      // คำขอเดียวกันที่กำลังโหลดอยู่ (เช่น สลับแท็บกลับมาเร็ว ๆ) → รอผลเดียวกัน ไม่ยิงซ้ำ
      let p = manual ? undefined : fullInflight.get(reqId);
      if (!p) {
        const params = new URLSearchParams({ market: item.market, pack: "1" });
        p = fetch(`/api/stock/${encodeURIComponent(item.symbol)}?${params}`)
          .then(async r => ({ ok: r.ok, json: unpackStock(await r.json()) }));
        fullInflight.set(reqId, p);
        const mine = p;
        void mine.finally(() => { if (fullInflight.get(reqId) === mine) fullInflight.delete(reqId); }).catch(() => {});
      }
      // อัปเดต state เฉพาะใน callback ตอนได้ผล (ไม่ตั้งค่าทันทีตอนเรียก)
      return p.then(res => {
        if (stale()) return;
        if (!res.ok) throw new Error(res.json.error ?? "ไม่พบข้อมูลหุ้น");
        const json = res.json as StockData;
        setData(json);
        setLoadError(e => (e?.id === reqId ? null : e));
        putCachedStock(reqId, json);
        fullAt.set(reqId, Date.now());
        if (manual) {
          const time = new Date().toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
          setToast(`อัปเดต ${normalizeInput(item.symbol)} แล้ว · ${time}`);
        }
      }).catch(err => {
        if (stale()) return;
        const message = err instanceof Error ? err.message : "โหลดข้อมูลไม่สำเร็จ";
        if (manual) {
          // กดรีเฟรชเองแล้วพลาด: เก็บข้อมูลเดิมไว้ แจ้งเตือนแทนการล้างหน้า
          setToastError(true);
          setToast(`อัปเดตไม่สำเร็จ: ${message}`);
        } else if (!silent) {
          setData(null);
          setLoadError({ id: reqId, msg: message });
        }
      });
    },
    [activeItem]
  );
  const refreshStock = () => {
    setManualBusy(true);
    setToastError(false);
    void fetchStock(true).finally(() => setManualBusy(false));
  };


  // เปิดหน้าวิเคราะห์แล้ว → โหลดโค้ดกราฟล่วงหน้าตอนเครื่องว่าง (กดแท็บกราฟแล้วขึ้นทันที)
  useEffect(() => {
    if (view !== "detail") return;
    const t = window.setTimeout(() => { void import("@/components/StockChart"); }, 1500);
    return () => window.clearTimeout(t);
  }, [view]);
  // แสดงข้อมูลที่ Watchlist โหลดไว้ทันที (ปรับระหว่างเรนเดอร์ตอนเปลี่ยนหุ้น) แล้วโหลดชุดเต็มตามมาใน effect
  const activeId = activeItem ? watchlistId(activeItem) : null;
  const [seededFor, setSeededFor] = useState<string | null>(null);
  const error = loadError && loadError.id === activeId ? loadError.msg : "";
  const loading = manualBusy || (loaded && !!activeId && !rawData && !error);
  if (loaded && activeId && seededFor !== activeId) {
    setSeededFor(activeId);
    const cached = getCachedStock(activeId);
    if (cached) setData(cached);
  }
  useEffect(() => {
    // ชุดเต็มโหลดเฉพาะตอนเปิดหน้าวิเคราะห์ (หน้ารายการใช้ชุด lite ของ Watchlist อยู่แล้ว · เดิมโหลดตัวแรกทิ้งไว้ทุกครั้งที่เปิดแอป)
    if (!loaded || !activeItem || view !== "detail") return;
    const id = watchlistId(activeItem);
    const cached = getCachedStock(id);
    // เพิ่งโหลดชุดเต็มไม่เกิน 1 นาที (เช่น สลับแท็บไปมา) → ใช้ของเดิม ไม่ยิงซ้ำ
    if (!(cached && Date.now() - (fullAt.get(id) ?? 0) < FULL_FRESH_MS)) fetchStock();
    // ข้อมูลวิเคราะห์ (แนวรับ/ต้าน สัญญาณ) ดึงใหม่เงียบ ๆ ทุก 3 นาที เท่ากับ Watchlist · ราคาสดมาจากด้านบนทุก 5 วิ
    const t = window.setInterval(() => { if (document.visibilityState === "visible") fetchStock(false, true); }, 3 * 60 * 1000);
    return () => window.clearInterval(t);
  }, [loaded, activeItem, fetchStock, view]);

  return (
    <div className="app-shell">
      <AppNavigation active="stocks" />
      {view === "list" && (
        <WatchlistList
          items={items}
          signals={mergedSignals}
          quotes={watchlistQuotes}
          onRefresh={refreshWatchlist}
          refreshing={watchlistRefreshing}
          updatedAt={watchlistUpdatedAt}
          srTags={mergedWatchlistTags}
          onOpen={openStock}
          onSearch={openSearch}
          onRemove={removeStock}
          onReorder={reorderStock}
          onAdd={() => setAddOpen(true)}
          onToggleStock={toggleWatch}
          syncStatus={syncStatus}
          held={held}
        />
      )}
      {view === "detail" && (
        <div className="detail-bar">
          <button type="button" className="detail-back" onClick={backToList}>← Watchlist</button>
          {activeItem && (() => {
            // ดาวแสดงตลอด: โปร่ง = ยังไม่อยู่ใน Watchlist · เต็ม = อยู่แล้ว (กดเพื่อเอาออก)
            const saved = items.some(it => watchlistId(it) === watchlistId(activeItem));
            return (
              <button type="button" className={`star-btn${saved ? " on" : ""}`} aria-pressed={saved}
                aria-label={saved ? `เอา ${activeItem.symbol} ออกจาก Watchlist` : `เพิ่ม ${activeItem.symbol} ใน Watchlist`}
                title={saved ? "อยู่ใน Watchlist · กดเพื่อเอาออก" : "เพิ่มใน Watchlist"}
                onClick={() => toggleWatch(activeItem.symbol, activeItem.market)}>
                <StarIcon filled={saved} />
              </button>
            );
          })()}
          <button type="button" className={`wl-refresh bar-refresh${loading ? " spin" : ""}`} onClick={refreshStock} disabled={loading} aria-label="อัปเดตราคา" title="อัปเดตราคา">
            <svg className="rf-ico refresh-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v5h-5" /></svg>
          </button>
        </div>
      )}
      {view === "detail" && <>
      {loading && !selectedData && (
        <div className="sk-detail" aria-busy="true" aria-label="กำลังโหลด">
          <i className="sk" style={{ height: 120 }} />
          <i className="sk" style={{ height: 180 }} />
          <i className="sk" style={{ height: 140 }} />
        </div>
      )}
      {error && !loading && !selectedData && (
        <div className="state-banner error">{error}</div>
      )}

      {selectedData && tradePlan && (
        <StockDashboard
          onOverview={tab === "overview"}
          dr={selectedData.dr ?? null}
          onOpenUnderlying={sym => openSearch(sym, "US")}
          symbol={displaySymbol(selectedData.resolvedSymbol)}
          companyName={selectedData.longName}
          currentPrice={selectedData.lastClose}
          change={selectedData.change}
          changePercent={selectedData.changePercent}
          market={selectedData.market}
          assetKind={selectedData.assetKind}
          fairValue={selectedData.fairValue}
          tradePlan={tradePlan}
          nearSupport={nearSupport}
          nearResistance={nearResistance}
          loading={loading}
          onRefresh={refreshStock}
          trend={trend}
          events={selectedData.events}
          extended={selectedData.extended}
          logoSymbol={selectedData.resolvedSymbol}
          rev={reversalTag(selectedData)}
          dip={(() => { const c = chipSignalOf(selectedData); return c.dipKind ? { kind: c.dipKind, label: c.dipLabel, short: c.dipShort ?? null, drawdown: c.dipDrawdown ?? null } : null; })()}
        />
      )}

      {selectedData && (
        <div className="detail-tabs" role="tablist" aria-label="หัวข้อ">
          {([["overview", "ภาพรวม"], ["chart", "กราฟ"], ["plan", "แผนซื้อ"]] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => pickTab(k)}>{label}</button>
          ))}
        </div>
      )}

      {/* ภาพรวม: คะแนน (เมนูไปแต่ละหัวข้อ) → ควรทำอะไร → พื้นฐานบริษัท (สรุป + ตัวเลขแบบพับ) */}
      {tab === "overview" && score && <ScoreCard s={score} onJump={jumpTo} />}
      {tab === "overview" && groups?.[0].parts.length ? <h3 className="sec-head">📈 เทคนิค{groups[0].score != null && <b>{groups[0].score.toFixed(1)}</b>}</h3> : null}
      {tab === "overview" && <div id="sec-signal" className="sec-anchor">
      {selectedData && tradePlan && (
        <SignalSummary part="summary"
          data={selectedData}
          trend={trend}
          tradePlan={tradePlan}
          srMode={srMode}
          onModeChange={setSrMode}
          hits={currentHits}
          tolerancePercent={tagSettings.tolerancePercent}
          toleranceOptions={toleranceOptions}
          onToleranceChange={setTagTolerance}
        />
      )}
      </div>}
      {/* หุ้นที่ถืออยู่ → แผนซื้ออยู่ในหน้าปรับพอร์ต (หน้าต่างซื้อ/ขาย) · ที่นี่แสดงเฉพาะหุ้นที่ยังไม่ได้ถือ */}

      {tab === "overview" && selectedData && <>
        {selectedData.assetKind !== "gold-spot" && <h3 id="sec-fundsum" className="sec-head">🏢 พื้นฐาน{groups?.[1].score != null && <b>{groups[1].score.toFixed(1)}</b>}</h3>}
        {selectedData.assetKind === "stock" && <FundSummary data={selectedData} />}
        {selectedData.assetKind !== "gold-spot" && (
          <details id="sec-fund" className="fold sec-fold sec-anchor">
            <summary className="fold-head"><span className="fold-title">🏢 ตัวเลขพื้นฐาน</span><span className="fold-val">มูลค่า · งบ · ธุรกิจ</span><i className="fold-caret" aria-hidden="true" /></summary>
            <div className="sec-body">
          <div id="sec-value" className="sec-group">
            {selectedData.assetKind === "stock" && <FundamentalMetrics value={selectedData.fairValue} market={selectedData.market} price={selectedData.lastClose} />}
            {selectedData.assetKind === "stock" && (selectedData.deep === undefined
              ? <i className="sk" style={{ display: "block", height: 160, borderRadius: 14 }} aria-label="กำลังโหลดข้อมูลเชิงลึก" />
              : <DeepCards deep={selectedData.deep} trailingEps={selectedData.fairValue.trailingEps ?? null} part="value" />)}
          </div>
          {(selectedData.assetKind === "etf" || selectedData.assetKind === "gold-etf") && <EtfCard data={selectedData} />}
          {selectedData.assetKind === "stock" && selectedData.deep && <div id="sec-results" className="sec-group"><DeepCards deep={selectedData.deep} trailingEps={selectedData.fairValue.trailingEps ?? null} part="results" /></div>}
          {selectedData.company && <CompanyCard company={selectedData.company} />}
            </div>
          </details>
        )}
      </>}

      {/* แผนซื้อ: ตั้งซื้อเป็นขั้น → วันไหนเหมาะ DCA → ผลย้อนหลัง */}
      {/* หุ้นที่ถืออยู่ → แผนซื้ออยู่ในหน้าปรับพอร์ต (หน้าต่างซื้อ/ขาย) · ที่นี่แสดงเฉพาะหุ้นที่ยังไม่ได้ถือ */}
      {tab === "plan" && selectedData && activeItem && selectedData.assetKind !== "gold-spot" && (
        <BuyPlanCard id={watchlistId(activeItem)} price={selectedData.lastClose} candles={doneCandles} stop={tradePlan?.stopLoss ?? null} fmt={fmtMoney} cur={curSign} stage={stage?.stage ?? null} />
      )}
      {tab === "plan" && dca && selectedData && <DcaTimingCard t={dca} market={selectedData.market} />}
      {tab === "plan" && backtest && <BacktestCard r={backtest} fmt={fmtMoney} />}

      {/* กราฟ = เทคนิค: กราฟ → ช่วงวัฏจักร (Stage) → แท่งเทียนล่าสุด → แนวรับ/ต้าน */}
      {tab === "chart" && selectedData && activeItem && (
        <section className="chart-section">
          <StockChart
            symbol={activeItem.symbol}
            market={activeItem.market}
            pivot={selectedData.pivot}
            zones={selectedData.zones}
            mode={srMode}
          />
        </section>
      )}
      {tab === "chart" && stage && <StageCard stage={stage.stage} bars={stage.bars} />}
      {tab === "chart" && selectedData && doneCandles.length >= 40 && <CandlePatternCard data={selectedData} patterns={candlePats} />}
      {tab === "chart" && selectedData && tradePlan && (
        <SignalSummary part="levels"
          data={selectedData}
          trend={trend}
          tradePlan={tradePlan}
          srMode={srMode}
          onModeChange={setSrMode}
          hits={currentHits}
          tolerancePercent={tagSettings.tolerancePercent}
          toleranceOptions={toleranceOptions}
          onToleranceChange={setTagTolerance}
        />
      )}


      {toast && (
        <div className={`toast-banner${toastError ? " error" : ""}`} role="status">
          {toast}
        </div>
      )}

      </>}

      <AddStockFab
        open={addOpen}
        onOpenChange={setAddOpen}
        isSaved={(sym, m) => items.some(it => watchlistId(it) === watchlistId({ symbol: sym, market: m }))}
        onToggle={toggleWatch}
        onOpen={(sym, m) => { setAddOpen(false); openSearch(sym, m); }}
      />

      <footer className="app-footer">
        <p>เครื่องมือวิเคราะห์ — ไม่ใช่คำแนะนำการลงทุน</p>
      </footer>
    </div>
  );
}
