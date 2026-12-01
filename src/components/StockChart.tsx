"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  type ISeriesMarkersPluginApi,
  type Time,
  LineSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import {
  CHART_TIME_RANGES,
  chartFetchConfig,
  DEFAULT_CHART_RANGE,
  type ChartTimeRange,
} from "@/lib/chart-range";
import { priceHistoryExtremes } from "@/lib/price-history";
import { buildChartMovingAverage, CHART_MA_PERIODS } from "@/lib/chart-moving-average";
import type { Candle, PivotLevels, PriceZone, SrMode } from "@/lib/types";
import { computeStages, DAILY_STAGE, STAGE_INFO, WEEKLY_STAGE, type Stage } from "@/lib/stage";

interface StockChartProps {
  symbol: string;
  market: "TH" | "US";
  pivot: PivotLevels;
  zones: PriceZone[];
  mode: SrMode;
}

const CHART_COLORS = {
  background: "#15111f",
  text: "#a89fba",
  grid: "#211b2e",
  up: "#22c55e",
  down: "#ef4444",
  pivot: "#f0954a",
  resistance: "#f87171",
  support: "#4ade80",
  ema20: "#e2e8f0",
  ema50: "#a78bfa",
  sma200: "#fb923c",
};

const MA_LABELS: Record<(typeof CHART_MA_PERIODS)[number], string> = {
  20: "EMA 20",
  50: "EMA 50",
  200: "SMA 200",
};

function toChartTime(date: string): UTCTimestamp {
  const normalized = date.includes("T") ? date : `${date}T00:00:00Z`;
  return Math.floor(new Date(normalized).getTime() / 1000) as UTCTimestamp;
}

function measureChartSize(container: HTMLDivElement) {
  const width = container.clientWidth || container.parentElement?.clientWidth || 320;
  const height = container.clientHeight || container.parentElement?.clientHeight || 240;
  return {
    width: Math.max(width, 280),
    height: Math.max(height, 180),
  };
}

export default function StockChart({
  symbol,
  market,
  pivot,
  zones,
  mode,
}: StockChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const areaRef = useRef<ISeriesApi<"Area"> | null>(null);
  // แท่งเทียน / กราฟเส้น (จำค่าที่เลือกไว้)
  const [chartType, setChartType] = useState<"candle" | "line">("candle");
  // ดูเต็มจอ: ใช้ Fullscreen API ถ้าเครื่องรองรับ (Android/คอม) · iPhone ใช้ขยายเต็มหน้าแทน
  const shellRef = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const toggleFull = useCallback(async () => {
    const el = shellRef.current;
    if (!el) return;
    if (full) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      setFull(false);
      return;
    }
    setFull(true);
    if (el.requestFullscreen) {
      try {
        await el.requestFullscreen({ navigationUI: "hide" });
        const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
        await o?.lock?.("landscape").catch(() => {});
      } catch { /* ไม่รองรับ → ใช้ขยายเต็มหน้า */ }
    }
  }, [full]);
  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement) setFull(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("fullscreenchange", onFs); window.removeEventListener("keydown", onKey); };
  }, []);
  useEffect(() => {
    document.body.classList.toggle("chart-full-open", full);
    return () => document.body.classList.remove("chart-full-open");
  }, [full]);
  useEffect(() => { try { if (localStorage.getItem("chartType") === "line") setChartType("line"); } catch { /* ignore */ } }, []);
  const changeChartType = (t: "candle" | "line") => { setChartType(t); try { localStorage.setItem("chartType", t); } catch { /* ignore */ } };
  // Stage: แท่งเป็นสีตาม Stage + เส้นเฉลี่ย 150 วัน + ลูกศรจุดเปลี่ยน (ค่าเริ่มต้นเปิด · จำค่าที่เลือก)
  const [stageOn, setStageOn] = useState(true);
  useEffect(() => { try { if (localStorage.getItem("chartStage") === "0") setStageOn(false); } catch { /* ignore */ } }, []);
  const toggleStage = () => setStageOn(v => { try { localStorage.setItem("chartStage", v ? "0" : "1"); } catch { /* ignore */ } return !v; });
  const stageLineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const markersRef = useRef<{ candle: ISeriesMarkersPluginApi<Time> | null; area: ISeriesMarkersPluginApi<Time> | null }>({ candle: null, area: null });
  const maSeriesRef = useRef<
    Record<(typeof CHART_MA_PERIODS)[number], ISeriesApi<"Line"> | null>
  >({ 20: null, 50: null, 200: null });
  const priceLinesRef = useRef<{ series: ISeriesApi<"Candlestick"> | ISeriesApi<"Area">; line: ReturnType<ISeriesApi<"Candlestick">["createPriceLine"]> }[]>([]);
  const [timeRange, setTimeRange] = useState<ChartTimeRange>(DEFAULT_CHART_RANGE);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [chartLoading, setChartLoading] = useState(true);
  const [chartError, setChartError] = useState("");
  const [chartReady, setChartReady] = useState(false);

  const stockKey = `${symbol}::${market}`;

  useEffect(() => {
    setTimeRange(DEFAULT_CHART_RANGE);
    setCandles([]);
    setChartError("");
  }, [stockKey]);

  useEffect(() => {
    let cancelled = false;

    const loadChart = async () => {
      setChartLoading(true);
      setChartError("");

      try {
        const params = new URLSearchParams({
          market,
          timeRange,
        });
        const res = await fetch(
          `/api/stock/${encodeURIComponent(symbol)}/chart?${params}`
        );
        const json = await res.json();

        if (!res.ok) {
          throw new Error(json.error ?? "โหลดกราฟไม่สำเร็จ");
        }

        if (!cancelled) {
          setCandles(json.candles as Candle[]);
        }
      } catch (err) {
        if (!cancelled) {
          setCandles([]);
          setChartError(
            err instanceof Error ? err.message : "โหลดกราฟไม่สำเร็จ"
          );
        }
      } finally {
        if (!cancelled) {
          setChartLoading(false);
        }
      }
    };

    loadChart();

    return () => {
      cancelled = true;
    };
  }, [symbol, market, timeRange]);

  const visibleCandles = useMemo(() => {
    if (!candles.length) return [];
    const cutoff = new Date(candles[candles.length - 1].date);
    if (timeRange === "1Y") cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
    if (timeRange === "6M") cutoff.setUTCMonth(cutoff.getUTCMonth() - 6);
    return timeRange === "1Y" || timeRange === "6M"
      ? candles.filter(c => new Date(c.date) >= cutoff) : candles;
  }, [candles, timeRange]);
  const stageData = useMemo(() => {
    const cfg = chartFetchConfig(timeRange);
    if (cfg.intraday || candles.length < 40) return null;
    const opts = cfg.interval === "1wk" ? WEEKLY_STAGE : DAILY_STAGE;
    const r = computeStages(candles, opts);
    return r.current ? { ...r, period: opts.period, weekly: cfg.interval === "1wk" } : null;
  }, [candles, timeRange]);
  const stageMode = stageOn && !!stageData;
  const extremes = useMemo(() => {
    try { return priceHistoryExtremes(visibleCandles); } catch { return null; }
  }, [visibleCandles]);

  const applyChartData = useCallback(() => {
    const candleSeries = seriesRef.current;
    const area = areaRef.current;
    const chart = chartRef.current;
    if (!candleSeries || !area || !chart || candles.length === 0) return;

    const visibleStart = visibleCandles[0]?.date;
    const isLine = chartType === "line";
    candleSeries.applyOptions({ visible: !isLine });
    area.applyOptions({ visible: isLine });
    // index ใน candles ทั้งหมด (stage คิดจากข้อมูลเต็ม แม้จะแสดงแค่บางช่วง)
    const offset = candles.length - visibleCandles.length;
    const stageAt = (i: number): Stage | null => (stageMode ? stageData!.stages[offset + i] : null);
    candleSeries.setData(
      isLine ? [] : visibleCandles.map((c, i) => {
        const st = stageAt(i);
        const col = st ? STAGE_INFO[st].color : null;
        return {
          time: toChartTime(c.date),
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          ...(col ? { color: col, borderColor: col, wickColor: col } : {}),
        };
      })
    );
    const firstClose = visibleCandles[0]?.close ?? 0, lastClose = visibleCandles.at(-1)?.close ?? 0;
    const lineColor = lastClose >= firstClose ? CHART_COLORS.up : CHART_COLORS.down;
    area.applyOptions({ lineColor, topColor: `${lineColor}55`, bottomColor: `${lineColor}05` });
    area.setData(isLine ? visibleCandles.map(c => ({ time: toChartTime(c.date), value: c.close })) : []);
    const series = isLine ? area : candleSeries;

    // โหมด Stage: เหลือเส้นเฉลี่ย 150 วันเส้นเดียว (ซ่อน EMA อื่นให้กราฟโล่ง)
    const stageLine = stageLineRef.current;
    if (stageLine) {
      stageLine.setData(stageMode
        ? visibleCandles.map((c, i) => ({ time: toChartTime(c.date), value: stageData!.sma[offset + i] })).filter((p): p is { time: UTCTimestamp; value: number } => p.value != null)
        : []);
    }
    const markers = stageMode
      ? stageData!.changes.filter(ch => ch.index >= offset).map(ch => {
          const up = ch.stage === 1 || ch.stage === 2;
          return { time: toChartTime(candles[ch.index].date) as Time, position: up ? "belowBar" as const : "aboveBar" as const, shape: up ? "arrowUp" as const : "arrowDown" as const, color: STAGE_INFO[ch.stage].color, text: `S${ch.stage}` };
        })
      : [];
    markersRef.current.candle?.setMarkers(isLine ? [] : markers);
    markersRef.current.area?.setMarkers(isLine ? markers : []);

    for (const period of CHART_MA_PERIODS) {
      const maSeries = maSeriesRef.current[period];
      if (!maSeries) continue;

      if (candles.length >= period && !stageMode) {
        const points = buildChartMovingAverage(candles, period);
        maSeries.setData(
          points.filter(point => !visibleStart || point.date >= visibleStart).map((point) => ({
            time: toChartTime(point.date),
            value: point.value,
          }))
        );
      } else {
        maSeries.setData([]);
      }
    }

    priceLinesRef.current.forEach(({ series: s, line }) => s.removePriceLine(line));
    priceLinesRef.current = [];

    const addLine = (price: number, color: string, title: string, style = LineStyle.Dashed) => {
      const line = series.createPriceLine({
        price,
        color,
        lineWidth: 1,
        lineStyle: style,
        axisLabelVisible: true,
        title,
      });
      priceLinesRef.current.push({ series, line });
    };

    if (mode === "pivot") {
      addLine(pivot.pivot, CHART_COLORS.pivot, "P", LineStyle.Solid);
      addLine(pivot.r1, CHART_COLORS.resistance, "R1");
      addLine(pivot.r2, CHART_COLORS.resistance, "R2");
      addLine(pivot.s1, CHART_COLORS.support, "S1");
      addLine(pivot.s2, CHART_COLORS.support, "S2");
    } else {
      let res = 0;
      let sup = 0;
      zones.forEach((zone) => {
        const title =
          zone.type === "resistance"
            ? `ต้าน${++res}`
            : `รับ${++sup}`;
        addLine(
          zone.price,
          zone.type === "resistance"
            ? CHART_COLORS.resistance
            : CHART_COLORS.support,
          title
        );
      });
    }

    const spacing =
      timeRange === "1D"
        ? { barSpacing: 4, minBarSpacing: 1, rightOffset: 6 }
        : timeRange === "5D"
          ? { barSpacing: 3, minBarSpacing: 1, rightOffset: 6 }
          : timeRange === "1M"
            ? { barSpacing: 2, minBarSpacing: 0.5, rightOffset: 6 }
            : { barSpacing: 6, minBarSpacing: 0.5, rightOffset: 0 };

    chart.timeScale().applyOptions(spacing);
    chart.timeScale().fitContent();
  }, [candles, visibleCandles, pivot, zones, mode, timeRange, chartType, stageMode, stageData]);

  useEffect(() => {
    if (!containerRef.current) return;

    const container = containerRef.current;
    const { width, height } = measureChartSize(container);

    const chart = createChart(container, {
      width,
      height,
      layout: {
        background: { type: ColorType.Solid, color: CHART_COLORS.background },
        textColor: CHART_COLORS.text,
      },
      grid: {
        vertLines: { color: CHART_COLORS.grid },
        horzLines: { color: CHART_COLORS.grid },
      },
      rightPriceScale: { borderColor: CHART_COLORS.grid },
      timeScale: {
        borderColor: CHART_COLORS.grid,
        timeVisible: true,
        secondsVisible: false,
      },
      crosshair: { mode: 1 },
      handleScroll: { vertTouchDrag: false },
    });

    const series = chart.addSeries(CandlestickSeries, {
      upColor: CHART_COLORS.up,
      downColor: CHART_COLORS.down,
      borderUpColor: CHART_COLORS.up,
      borderDownColor: CHART_COLORS.down,
      wickUpColor: CHART_COLORS.up,
      wickDownColor: CHART_COLORS.down,
    });

    // กราฟเส้นแบบพื้นที่ (ซ่อนไว้จนกว่าจะเลือก)
    const area = chart.addSeries(AreaSeries, {
      lineColor: CHART_COLORS.up,
      topColor: `${CHART_COLORS.up}55`,
      bottomColor: `${CHART_COLORS.up}05`,
      lineWidth: 2,
      visible: false,
    });
    areaRef.current = area;

    const maColors: Record<(typeof CHART_MA_PERIODS)[number], string> = {
      20: CHART_COLORS.ema20,
      50: CHART_COLORS.ema50,
      200: CHART_COLORS.sma200,
    };

    for (const period of CHART_MA_PERIODS) {
      maSeriesRef.current[period] = chart.addSeries(LineSeries, {
        color: maColors[period],
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
      });
    }

    stageLineRef.current = chart.addSeries(LineSeries, {
      color: "#f8fafc",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    // autoScale ปิด: ไม่งั้นแกนราคาถูกดึงลงถึง 0
    markersRef.current = { candle: createSeriesMarkers(series, [], { autoScale: false }), area: createSeriesMarkers(area, [], { autoScale: false }) };

    chartRef.current = chart;
    seriesRef.current = series;
    setChartReady(true);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = Math.max(entry.contentRect.width, 280);
      const nextHeight = Math.max(entry.contentRect.height, 180);
      chart.applyOptions({ width: nextWidth, height: nextHeight });
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      areaRef.current = null;
      maSeriesRef.current = { 20: null, 50: null, 200: null };
      stageLineRef.current = null;
      markersRef.current = { candle: null, area: null };
      priceLinesRef.current = [];
      setChartReady(false);
    };
  }, []);

  useEffect(() => {
    if (!chartReady) return;
    applyChartData();
  }, [chartReady, applyChartData]);

  const activeMaPeriods = CHART_MA_PERIODS.filter((period) => candles.length >= period);
  const intervalLabel = chartFetchConfig(timeRange).label;

  return (
    <div ref={shellRef} className={`chart-shell${full ? " is-full" : ""}`}>
      <div className="chart-top-bar">
        <div className="chart-legend">
          {stageMode ? <>
            {([1, 2, 3, 4] as Stage[]).map(st => <span key={st} className="chart-legend-item stg-leg"><i style={{ background: STAGE_INFO[st].color }} />{st} {STAGE_INFO[st].name}</span>)}
            <span className="chart-legend-item stg-leg"><i className="stg-leg-line" />SMA{stageData!.period}{stageData!.weekly ? "w" : ""}</span>
          </> : activeMaPeriods.map((period) => (
            <span key={period} className={`chart-legend-item chart-legend-${period === 200 ? "sma" : "ema"}${period}`}>
              {MA_LABELS[period]} ({buildChartMovingAverage(candles, period).at(-1)?.value.toFixed(2)})
            </span>
          ))}
        </div>
        {stageData && <button type="button" className={`chart-stage-btn${stageOn ? " active" : ""}`} onClick={toggleStage} aria-pressed={stageOn} title="ระบายสีตาม Stage 1–4">Stage</button>}
        <span className="chart-type-toggle" role="group" aria-label="รูปแบบกราฟ">
          <button type="button" className={chartType === "candle" ? "active" : ""} onClick={() => changeChartType("candle")} aria-label="แท่งเทียน" title="แท่งเทียน">
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M4 1v3M4 11v4M12 3v2M12 12v2" stroke="currentColor" strokeWidth="1.4" /><rect x="2.5" y="4" width="3" height="7" rx=".6" fill="currentColor" /><rect x="10.5" y="5" width="3" height="7" rx=".6" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
          </button>
          <button type="button" className={chartType === "line" ? "active" : ""} onClick={() => changeChartType("line")} aria-label="กราฟเส้น" title="กราฟเส้น">
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M1 12l4-5 3 3 4-6 3 3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </span>
        <span className="chart-interval-badge">{intervalLabel}</span>
        <button type="button" className="chart-full-btn" onClick={toggleFull} aria-label={full ? "ออกจากเต็มจอ" : "ดูเต็มจอ"} title={full ? "ออกจากเต็มจอ" : "ดูเต็มจอ"}>
          {full
            ? <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            : <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>}
        </button>
      </div>
      <div className="chart-period-extremes" aria-live="polite">
        <span>{timeRange === "MAX" ? "10Y" : timeRange}</span>
        {chartLoading ? <span>กำลังโหลด…</span> : chartError || !extremes ? <span>ไม่มีข้อมูลต่ำสุด–สูงสุด</span> : <>
          <span title={"วันที่ " + extremes.lowDate}>ต่ำสุด <b>{extremes.low.toLocaleString("en-US", {maximumFractionDigits: 4})}</b></span>
          <span title={"วันที่ " + extremes.highDate}>สูงสุด <b>{extremes.high.toLocaleString("en-US", {maximumFractionDigits: 4})}</b></span>
          <span>{market === "TH" ? "THB" : "USD"}</span>
        </>}
      </div>
      <div className="chart-canvas-wrap">
        {chartLoading && <div className="chart-loading">กำลังโหลดกราฟ...</div>}
        {chartError && !chartLoading && (
          <div className="chart-loading chart-loading-error">{chartError}</div>
        )}
        <div ref={containerRef} className="chart-canvas" />
      </div>
      <div className="chart-range-bar" role="toolbar" aria-label="ช่วงเวลากราฟ">
        {CHART_TIME_RANGES.map((range) => (
          <button
            key={range}
            type="button"
            className={`chart-range-btn${timeRange === range ? " active" : ""}`}
            onClick={() => setTimeRange(range)}
            disabled={chartLoading && timeRange === range}
          >
            {range}
          </button>
        ))}
      </div>
    </div>
  );
}
