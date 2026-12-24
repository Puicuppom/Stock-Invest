import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useHydrated } from "@/hooks/useClientStore";
import type { LiveQuote } from "@/lib/yahoo-quote";
import { findSrHits, type SrHit } from "@/lib/sr-levels";
import { compactLevels, nearLevel, type CompactLevel } from "@/lib/row-signal";
import { unpackStock } from "@/lib/candle-pack";
import type { SrMode, StockData, WatchlistItem } from "@/lib/types";
import { watchlistId } from "@/lib/watchlist-id";
import { analyzeTrend, type TrendKind } from "@/lib/trend";
import { reversalTag, type ReversalTag } from "@/lib/reversal";
import { eventBadges, type EventBadge } from "@/lib/events";
import { analyzeDip, type DipKind } from "@/lib/dip";
import { analyzeEtfDip } from "@/lib/etf";
import { appToast, nowHHMM } from "@/lib/app-toast";
import { stockScore, type StockScore } from "@/lib/stock-score";
import { stageNow, type Stage } from "@/lib/stage";
import { completedCandles } from "@/lib/screener";
import { closedPauseMs, getPrices, publishPrices, subscribePrices } from "@/lib/live-prices";

/** แจ้งครั้งเดียวต่อการเปิดเว็บ เมื่อราคาสดชุดแรกมาถึง */
let announcedOpen = false;

const POLL_MS = 3 * 60 * 1000;

export type WatchlistSrTags = Record<string, SrHit[]>;

/** สัญญาณย่อสำหรับชิปใน Watchlist */
export interface ChipSignal {
  trend: TrendKind | null;
  trendLabel: string | null;
  changePercent: number;
  /** งบ/XD ที่ใกล้ที่สุดภายใน 14 วัน */
  event: EventBadge | null;
  /** คำตัดสินหุ้นดีลดราคา (แสดงไอคอนเฉพาะ good / trap / watch) */
  dipKind: DipKind | null;
  /** ราคาล่าสุด (รวมก่อนเปิด/หลังปิด) และชื่อบริษัท สำหรับรายการแบบ Dime */
  price: number;
  name: string | null;
  dipLabel: string | null;
  /** สัญญาณกลับตัว ลงแล้วขึ้น / ขึ้นแล้วลง */
  rev?: ReversalTag | null;
  /** % ลงจากจุดสูงสุด */
  dipDrawdown?: number | null;
  /** ข้อความสั้นบนชิป (ETF ใช้คำต่างจากหุ้น) */
  dipShort?: string | null;
  /** ราคาปิด ~1 เดือนล่าสุด สำหรับกราฟเส้นจิ๋ว */
  spark?: number[];
  /** % นี้มาจากราคาก่อนเปิด/หลังปิด */
  extSession: "pre" | "post" | "night" | null;
  /** คะแนนหุ้น 1–10 (null = ข้อมูลน้อยเกินไป) */
  score?: number | null;
  scoreTone?: StockScore["tone"] | null;
  /** แนวรับ/ต้านแบบย่อทั้ง 2 โหมด → คิด "ใกล้แนว" จากราคาสดได้ทุกหน้า */
  lv?: Record<SrMode, CompactLevel[]>;
  /** Stage 1–4 (เส้นเฉลี่ย 150 วัน) · stageBars = อยู่มากี่วัน */
  stage?: Stage | null;
  stageBars?: number;
  /** วันงบ/XD ถัดไป (วันที่ตามเวลาตลาด) สำหรับปฏิทินประกาศ */
  dates?: { earnings: string | null; earnEst: boolean; xd: string | null; market: "TH" | "US" } | null;
}
export type WatchlistSignals = Record<string, ChipSignal>;

export function chipSignalOf(data: StockData): ChipSignal {
  const trend = analyzeTrend(data);
  const event = eventBadges(data.events, data.market)
    .filter(b => b.days >= 0)
    .sort((a, b) => a.days - b.days)[0] ?? null;
  const isEtf = data.assetKind === "etf" || data.assetKind === "gold-etf";
  const etfDip = isEtf ? analyzeEtfDip(data.candles) : null;
  const dip = isEtf ? (etfDip && (etfDip.kind === "good" || etfDip.kind === "watch") ? { kind: etfDip.kind as DipKind, verdict: etfDip.verdict, drawdownPercent: etfDip.drawdownPercent } : null) : analyzeDip(data);
  const dipLabel = dip && dip.drawdownPercent != null && dip.kind !== "na" && dip.kind !== "notdeep" ? `${dip.verdict} (${dip.drawdownPercent.toFixed(0)}% จากจุดสูงสุด)` : null;
  const sc = stockScore(data);
  const st = stageNow(completedCandles(data));
  return { stage: st?.stage ?? null, stageBars: st?.bars ?? 0, score: sc?.score ?? null, scoreTone: sc?.tone ?? null, trend: trend?.kind ?? null, trendLabel: trend?.label ?? null, changePercent: data.extended?.changePercent ?? data.changePercent, extSession: data.extended?.session ?? null, event, dipKind: dip?.kind ?? null, dipLabel, dipDrawdown: dip?.drawdownPercent ?? null, rev: reversalTag(data), dipShort: isEtf && dip ? (dip.kind === "good" ? "ETF ลดราคา" : "ETF ย่อตัว") : null, price: data.extended?.price ?? data.lastClose, name: data.longName, dates: data.events ? { earnings: data.events.earningsDate, earnEst: data.events.earningsEstimate, xd: data.events.exDividendDate, market: data.market } : null, spark: data.candles.slice(-22).map(c => c.close), lv: compactLevels(data.pivot, data.zones) };
}

interface UseSrWatchlistTagsOptions {
  items: WatchlistItem[];
  loaded: boolean;
  tolerancePercent: number;
  srMode: SrMode;
}

/** ข้อมูลหุ้นล่าสุดที่โหลดไว้ (ใช้เปิดหน้าวิเคราะห์ได้ทันทีก่อนโหลดชุดเต็ม) */
const stockCache = new Map<string, StockData>();
export const getCachedStock = (id: string) => stockCache.get(id) ?? null;
export const putCachedStock = (id: string, data: StockData) => { stockCache.set(id, data); };

async function fetchStock(item: WatchlistItem): Promise<StockData | null> {
  // lite = ราคาย้อนหลัง ~1.5 ปี (พอสำหรับสัญญาณ) โหลดเร็วกว่าชุดเต็ม 10 ปี
  const params = new URLSearchParams({ market: item.market, mode: "lite", pack: "1" });
  // ตัดที่ 25 วิ: เน็ตค้าง/เซิร์ฟเวอร์ช้า ไม่ให้คิวสัญญาณติดทั้งรายการ
  const res = await fetch(`/api/stock/${encodeURIComponent(item.symbol)}?${params}`, { signal: AbortSignal.timeout(25_000) });
  if (!res.ok) return null;
  const data = unpackStock((await res.json()) as StockData);
  stockCache.set(watchlistId(item), data);
  return data;
}

export type WatchlistQuotes = Record<string, LiveQuote>;

const QUOTE_POLL_MS = 5 * 1000;
const FX_SYMBOL = "THB=X";
const FX_KEY = `${FX_SYMBOL}::US`;
/** ดึงไม่สำเร็จ (เช่น Yahoo จำกัดการดึง) → พัก 30 วิ แล้วค่อยกลับมาถี่ตามเดิม */
const QUOTE_BACKOFF_MS = 30 * 1000;

const CACHE_KEYS = { quotes: "wlQuotes:v1", signals: "wlSignals:v2", tags: "wlTags:v1" } as const;
const saveTimers: Record<string, number> = {};
function saveLater(key: string, value: object) {
  if (!Object.keys(value).length) return;
  window.clearTimeout(saveTimers[key]);
  saveTimers[key] = window.setTimeout(() => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* เต็ม → ข้าม */ } }, 800);
}
// ใช้แคช CDN ได้แล้ว (ไม่แนบโทเคน) → ส่วนใหญ่ตอบในไม่กี่ร้อยมิลลิวินาที ขยับเป็น 6 ตัวพร้อมกัน
const CONCURRENCY = 6;
/** วิเคราะห์เต็ม (แนวรับ/Stage/คะแนน) เปลี่ยนช้า → ตัวที่เพิ่งวิเคราะห์ภายใน 10 นาทีไม่ต้องดึงใหม่
 * (เปลี่ยนแท็บไปมา/สลับแอป ไม่ยิง /api/stock ซ้ำทั้งรายการ) · กดรีเฟรชเอง = ดึงใหม่ทั้งหมด */
const FULL_TTL_MS = 10 * 60 * 1000;
const AT_KEY = "wlSignalsAt:v2";
const analyzedAt: Record<string, number> = (() => {
  if (typeof window === "undefined") return {};
  try { return JSON.parse(localStorage.getItem(AT_KEY) || "{}") as Record<string, number>; } catch { return {}; }
})();
const inflightFull = new Set<string>();

/** ใช้ hook นี้ 2 ที่ (หน้า Watchlist + การ์ดวันนี้) → คำขอรายการเดียวกันภายใน 4 วิ ใช้ผลร่วมกัน ไม่ยิงซ้ำ */
const QUOTE_SHARE_MS = 4_000;
let lastQuotes: { key: string; at: number; p: Promise<WatchlistQuotes | null> } | null = null;

/** หุ้นที่ถืออยู่ทุกพอร์ตในหน้าปรับพอร์ต (อ่านจากเครื่อง) → ดึงราคามาพร้อม Watchlist ตั้งแต่หน้าวิเคราะห์
 *  เปิดหน้าปรับพอร์ตแล้วมีราคาครบทันที ไม่ต้องรอดึงเอง · กติกาเดียวกับ portfolio-summary:
 *  หุ้นไทย .BK ทุกพอร์ต · ตัวย่อหุ้น US เฉพาะพอร์ตหุ้น (พอร์ตบาท = กองทุน) · ไม่เอาเงินสด/กองทุน */
const US_TICKER = /^[A-Z]{1,5}([.-][A-Z]{1,2})?$/;
function portfolioQuoteItems(): string[] {
  if (typeof window === "undefined") return [];
  const out: string[] = [];
  try {
    const idx = JSON.parse(localStorage.getItem("rbPortfolioIndex") || "null") as { list?: { id?: string; cur?: string }[] } | null;
    const list = [{ id: "main", cur: undefined as string | undefined }, ...((idx?.list ?? []).filter(p => p?.id && p.id !== "main").map(p => ({ id: String(p.id), cur: p.cur })))];
    for (const pf of list) {
      const raw = localStorage.getItem(pf.id === "main" ? "myPortfolio" : `pf:${pf.id}:myPortfolio`);
      const assets = raw ? (JSON.parse(raw) as { name?: string; kind?: string }[]) : [];
      for (const a of assets) {
        const n = String(a?.name ?? "").toUpperCase().trim();
        if (!n || a?.kind === "cash" || /^(USD|THB|CASH|เงินสด)$/i.test(n)) continue;
        if (/\.BK$/.test(n)) out.push(`${encodeURIComponent(n.replace(/\.BK$/, ""))}:TH`);
        else if (pf.cur !== "THB" && US_TICKER.test(n)) out.push(`${encodeURIComponent(n)}:US`);
      }
    }
  } catch { /* ข้อมูลพอร์ตเสีย/ไม่มี → ข้าม */ }
  return out;
}

function fetchQuotes(items: WatchlistItem[]): Promise<WatchlistQuotes | null> {
  const wl = items.map(it => `${encodeURIComponent(it.symbol)}:${it.market}`);
  // Watchlist มาก่อน แล้วต่อด้วยหุ้นในพอร์ตที่ยังไม่มี (API รับได้ 60 รายการ เผื่อ 1 ช่องให้เรทแลกเงิน)
  const q = [...new Set([...wl, ...portfolioQuoteItems()])].slice(0, 59).join(",");
  const now = Date.now();
  if (lastQuotes && lastQuotes.key === q && now - lastQuotes.at < QUOTE_SHARE_MS) return lastQuotes.p;
  const p = fetchQuotesNow(q);
  lastQuotes = { key: q, at: now, p };
  return p;
}

async function fetchQuotesNow(q: string): Promise<WatchlistQuotes | null> {
  try {
    // ตัดที่ 12 วิ: ถ้าค้าง ราคาจะไม่หยุดอัปเดตถาวร (เดิม inflight ค้าง = ราคาค้างทั้งหน้า)
    // พ่วงอัตราแลกเปลี่ยน USD/THB ไปในคำขอเดียวกัน → หน้าปรับพอร์ตได้เรทพร้อมราคา ไม่ต้องรอดึงแยก
    const res = await fetch(`/api/quotes?items=${q ? `${q},` : ""}${encodeURIComponent(FX_SYMBOL)}:US`, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return null;
    const quotes = ((await res.json()) as { quotes?: WatchlistQuotes }).quotes ?? null;
    const fx = quotes?.[FX_KEY];
    if (fx && fx.price > 0) {
      try { localStorage.setItem("fxMid:v1", String(fx.price)); localStorage.setItem("fxMidAt:v1", String(Date.now())); } catch { /* ignore */ }
    }
    return quotes;
  } catch {
    return null;
  }
}

/**
 * ราคา: ดึงทุกตัวในคำขอเดียว ทุก 30 วินาที (เร็ว)
 * สัญญาณ (แนวโน้ม/แนวรับ/ลดราคา): วิเคราะห์เต็มทีละ 4 ตัวพร้อมกัน ทุก 3 นาที แสดงทีละตัวเมื่อเสร็จ
 */
export function useSrWatchlistTags({
  items,
  loaded,
  tolerancePercent,
  srMode,
  quotePollMs = QUOTE_POLL_MS,
}: UseSrWatchlistTagsOptions & { quotePollMs?: number }) {
  const [tags, setTags] = useState<WatchlistSrTags>({});
  const [signals, setSignals] = useState<WatchlistSignals>({});
  const [quotes, setQuotes] = useState<WatchlistQuotes>({});
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const lastTickRef = useRef(0);

  // เปิดหน้า: ใช้ราคา/สัญญาณล่าสุดที่จำไว้ในเครื่องก่อน (เห็นตัวเลขทันที) แล้วค่อยอัปเดตเป็นของสด
  // (ทำครั้งเดียวหลัง hydrate · ปรับระหว่างเรนเดอร์ → ตัวเลขขึ้นตั้งแต่เฟรมแรกที่วาดในเครื่อง)
  const hydrated = useHydrated();
  const [seeded, setSeeded] = useState(false);
  if (hydrated && !seeded) {
    setSeeded(true);
    const read = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) || "null") as T | null; } catch { return null; } };
    const q = read<WatchlistQuotes>(CACHE_KEYS.quotes), sg = read<WatchlistSignals>(CACHE_KEYS.signals), tg = read<WatchlistSrTags>(CACHE_KEYS.tags);
    // ราคากลางทั้งเว็บ (ใหม่กว่า) ทับค่าที่จำไว้
    const shared = getPrices() as unknown as WatchlistQuotes;
    setQuotes(prev => ({ ...(q ?? {}), ...shared, ...prev }));
    if (sg) setSignals(prev => ({ ...sg, ...prev }));
    if (tg) setTags(prev => ({ ...tg, ...prev }));
  }
  // Watchlist ว่าง → ล้างราคา/สัญญาณ (เช็คตอนเรนเดอร์ · ไม่วนเพราะล้างแล้วว่าง)
  if (loaded && items.length === 0 && (Object.keys(quotes).length || Object.keys(tags).length || Object.keys(signals).length)) {
    setQuotes({}); setTags({}); setSignals({});
  }
  useEffect(() => { saveLater(CACHE_KEYS.quotes, quotes); }, [quotes]);
  // หน้าอื่น (ปรับพอร์ต / หน้าหุ้น / หุ้นเด่น) ดึงราคามา → Watchlist ได้ราคาเดียวกันทันที
  useEffect(() => subscribePrices(changed => setQuotes(prev => ({ ...prev, ...(changed as unknown as WatchlistQuotes) }))), []);
  useEffect(() => { saveLater(CACHE_KEYS.signals, signals); }, [signals]);
  const signalsRef = useRef(signals);
  useEffect(() => { signalsRef.current = signals; }, [signals]);
  useEffect(() => { saveLater(CACHE_KEYS.tags, tags); }, [tags]);

  // ราคาเร็ว
  useEffect(() => {
    if (!loaded || items.length === 0) return;
    let alive = true;
    let inflight = false, pauseUntil = 0;
    // silent = อัปเดตอัตโนมัติเบื้องหลัง (ไม่หมุนปุ่ม) · ไม่ silent = เปิดหน้า/กดรีเฟรชเอง
    const run = async (silent = false) => {
      if (document.visibilityState !== "visible" || inflight) return;
      if (silent && Date.now() < pauseUntil) return;
      inflight = true;
      if (!silent) setRefreshing(true);
      const q = await fetchQuotes(items);
      inflight = false;
      if (!alive) return;
      if (!silent) setRefreshing(false);
      // เรทแลกเงินซื้อขาย 24 ชม. → ไม่นับตอนเช็กว่าตลาดปิดหมด (ไม่งั้นกลางคืนจะดึงถี่ทุก 5 วิ)
      const qStocks = q ? Object.fromEntries(Object.entries(q).filter(([k]) => k !== FX_KEY)) : null;
      const pause = qStocks && Object.keys(qStocks).length ? closedPauseMs(qStocks) : 0;
      pauseUntil = q ? (pause ? Date.now() + pause : 0) : Date.now() + QUOTE_BACKOFF_MS;
      if (q) {
        publishPrices(q);
        setQuotes(prev => ({ ...prev, ...q })); setUpdatedAt(Date.now());
        if (!announcedOpen && Object.keys(q).length) { announcedOpen = true; appToast(`✓ อัปเดตราคาล่าสุด · ${nowHHMM()}`); }
      }
    };
    run();
    const timer = window.setInterval(() => run(true), quotePollMs);
    const onVisible = () => { if (document.visibilityState === "visible") run(true); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [items, loaded, tick, quotePollMs]);

  // สัญญาณจากการวิเคราะห์เต็ม
  useEffect(() => {
    if (!loaded || items.length === 0) return;
    let alive = true;
    const forceAll = tick !== lastTickRef.current;   // กดรีเฟรชเอง
    lastTickRef.current = tick;

    const runCheck = async (force = false) => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      const queue = items.filter(it => {
        const id = watchlistId(it);
        if (inflightFull.has(id)) return false;
        // ไม่มีผลวิเคราะห์ในเครื่อง (เช่น cache ถูกล้างตอนโหลด) → วิเคราะห์ใหม่ แม้เวลาบอกว่าเพิ่งทำ
        return force || !signalsRef.current[id] || !(now - (analyzedAt[id] ?? 0) < FULL_TTL_MS);
      });
      if (!queue.length) return;
      const worker = async () => {
        for (let item = queue.shift(); item; item = queue.shift()) {
          const id = watchlistId(item);
          inflightFull.add(id);
          const data = await fetchStock(item).catch(() => null);
          inflightFull.delete(id);
          if (data) { analyzedAt[id] = Date.now(); try { localStorage.setItem(AT_KEY, JSON.stringify(analyzedAt)); } catch { /* ignore */ } }
          if (!alive || !data) continue;
          const hits = findSrHits(data.pivot, data.zones, data.lastClose, srMode, tolerancePercent);
          setSignals(prev => ({ ...prev, [id]: chipSignalOf(data) }));
          setTags(prev => {
            const next = { ...prev };
            if (hits.length > 0) next[id] = hits; else delete next[id];
            return next;
          });
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
    };

    runCheck(forceAll);
    const timer = window.setInterval(() => runCheck(), POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") runCheck();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [items, loaded, tolerancePercent, srMode, tick]);

  const refresh = useCallback(() => setTick(t => t + 1), []);

  // "ใกล้แนวรับ/ต้าน" คิดจากราคาสดทุกครั้ง (เดิมใช้ราคาตอนวิเคราะห์ → ค้างไม่ตรงหน้าหุ้น)
  const liveTags = useMemo(() => {
    const out: WatchlistSrTags = {};
    for (const item of items) {
      const id = watchlistId(item), sig = signals[id];
      if (!sig?.lv) { if (tags[id]) out[id] = tags[id]; continue; }
      const price = quotes[id]?.price ?? sig.price;
      const hit = nearLevel(sig.lv[srMode], price, tolerancePercent);
      if (hit) out[id] = [{ kind: hit.kind, price, distancePercent: (Math.abs(price - hit.price) / hit.price) * 100,
        level: { price: hit.price, label: hit.kind === "support" ? "แนวรับ" : "แนวต้าน", kind: hit.kind, source: srMode === "pivot" ? "pivot" : "swing" } }];
    }
    return out;
  }, [items, signals, quotes, tags, srMode, tolerancePercent]);
  return { tags: liveTags, signals, quotes, refresh, refreshing, updatedAt };
}
