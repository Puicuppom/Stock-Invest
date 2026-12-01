import { chartFetchConfig, type ChartTimeRange } from "./chart-range";
import type { Candle } from "./types";

export const revalidate = 900;

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        longName?: string;
        shortName?: string;
        instrumentType?: string;
        quoteType?: string;
        /** ช่วงเวลาซื้อขายของวันนี้ตามตลาดจริง (Yahoo ปรับตามเวลาฤดูร้อน/วันหยุด/ตารางใหม่ให้เอง) */
        currentTradingPeriod?: { regular?: { start?: number; end?: number } };
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: (number | null)[];
          high?: (number | null)[];
          low?: (number | null)[];
          close?: (number | null)[];
          volume?: (number | null)[];
        }>;
      };
    }>;
    error?: { description?: string };
  };
}

export interface YahooChartData {
  candles: Candle[];
  longName: string | null;
  shortName: string | null;
  instrumentType: string | null;
  /** unix วินาที เวลาปิดตลาดรอบปกติของวันล่าสุด (null = ไม่ทราบ) */
  regularEnd?: number | null;
}

function formatCandleDate(timestamp: number, intraday: boolean): string {
  const date = new Date(timestamp * 1000);
  return intraday ? date.toISOString() : date.toISOString().slice(0, 10);
}

export async function fetchYahooCandles(
  resolvedSymbol: string,
  interval: string,
  range: string,
  intraday: boolean
): Promise<YahooChartData> {
  const url = new URL(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(resolvedSymbol)}`
  );
  url.searchParams.set("interval", interval);
  if (range === "full") {
    url.searchParams.set("period1", "0");
    url.searchParams.set("period2", String(Math.floor(Date.now() / 1000)));
  } else {
    url.searchParams.set("range", range);
  }

  const res = await fetch(url.toString(), {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    },
    // ไม่ใช้แคชข้อมูลของ Next: ถ้ารอบดึงใหม่ล้มเหลว (เช่น Yahoo จำกัด) มันจะเสิร์ฟของเก่าค้างได้เป็นวัน
    // ภาระการดึงคุมด้วยแคช CDN ของ API (60–120 วิ) แทน
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    // ข้อความที่ผู้ใช้เห็น: ภาษาไทย บอกสาเหตุที่น่าจะเป็น
    if (res.status === 404) throw new Error("ไม่พบหุ้นตัวนี้ · ตรวจตัวย่อ และเลือกตลาด US/ไทย ให้ถูก");
    if (res.status === 429) throw new Error("แหล่งข้อมูลราคาขอให้รอสักครู่ · ลองใหม่อีกครั้ง");
    throw new Error(`ดึงข้อมูลราคาไม่สำเร็จ (${res.status}) · ลองใหม่อีกครั้ง`);
  }

  const json = (await res.json()) as YahooChartResponse;
  const result = json.chart?.result?.[0];

  if (!result?.timestamp?.length) {
    throw new Error(json.chart?.error?.description ?? "No chart data");
  }

  const quote = result.indicators?.quote?.[0];
  if (!quote) {
    throw new Error("Missing quote indicators");
  }

  const candles: Candle[] = [];

  for (let i = 0; i < result.timestamp.length; i++) {
    const open = quote.open?.[i];
    const high = quote.high?.[i];
    const low = quote.low?.[i];
    const close = quote.close?.[i];

    if (open == null || high == null || low == null || close == null) {
      continue;
    }

    candles.push({
      date: formatCandleDate(result.timestamp[i], intraday),
      open,
      high,
      low,
      close,
      volume: quote.volume?.[i] ?? 0,
    });
  }

  return {
    candles: candles.sort((a, b) => a.date.localeCompare(b.date)),
    longName: result.meta?.longName ?? null,
    shortName: result.meta?.shortName ?? null,
    instrumentType: result.meta?.instrumentType ?? null,
    regularEnd: result.meta?.currentTradingPeriod?.regular?.end ?? null,
  };
}

export async function fetchDailyCandles(
  resolvedSymbol: string
): Promise<YahooChartData> {
  // Yahoo range=max often caps ~160 bars; 10y daily gives 2000+ for EMA/S/R.
  return fetchYahooCandles(resolvedSymbol, "1d", "10y", false);
}

export async function fetchChartCandles(
  resolvedSymbol: string,
  timeRange: ChartTimeRange
): Promise<Candle[]> {
  const config = chartFetchConfig(timeRange);
  const { candles } = await fetchYahooCandles(
    resolvedSymbol,
    config.interval,
    config.range,
    config.intraday
  );
  return candles;
}
