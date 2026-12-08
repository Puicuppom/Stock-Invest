import { NextRequest, NextResponse } from "next/server";
import { packCandles } from "@/lib/candle-pack";
import {
  chartFetchConfig,
  CHART_TIME_RANGES,
  DEFAULT_CHART_RANGE,
  type ChartTimeRange,
} from "@/lib/chart-range";
import { fetchChartCandles } from "@/lib/chart-service";
import { resolveSymbol } from "@/lib/symbol";

function parseTimeRange(value: string | null): ChartTimeRange {
  if (value && CHART_TIME_RANGES.includes(value as ChartTimeRange)) {
    return value as ChartTimeRange;
  }
  return DEFAULT_CHART_RANGE;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ symbol: string }> }
) {
  const { symbol } = await params;
  const market = request.nextUrl.searchParams.get("market") as "TH" | "US" | null;
  const timeRange = parseTimeRange(request.nextUrl.searchParams.get("timeRange"));

  try {
    const resolvedSymbol = resolveSymbol(
      decodeURIComponent(symbol),
      market ?? "US"
    );
    if (!resolvedSymbol) {
      return NextResponse.json({ error: "Stock not found" }, { status: 404 });
    }

    const candles = await fetchChartCandles(resolvedSymbol, timeRange);
    if (candles.length === 0) {
      return NextResponse.json({ error: "No chart data" }, { status: 404 });
    }

    // ปัดทศนิยม (Yahoo ส่ง 15 หลัก) · ?pack=1 + แท่งรายวัน/สัปดาห์ → แบบคอลัมน์ · CDN จำ: รายวัน 10 นาที / ระหว่างวัน 1 นาที
    const r = (v: number) => (Number.isFinite(v) ? (Math.abs(v) >= 1 ? Math.round(v * 1e4) / 1e4 : Math.round(v * 1e6) / 1e6) : v);
    const rounded = candles.map(c => ({ ...c, open: r(c.open), high: r(c.high), low: r(c.low), close: r(c.close), volume: Math.round(c.volume) }));
    const intraday = chartFetchConfig(timeRange).intraday;
    const headers = { "Cache-Control": intraday ? "public, s-maxage=60, stale-while-revalidate=300" : "public, s-maxage=600, stale-while-revalidate=3600" };
    const cp = request.nextUrl.searchParams.get("pack") === "1" ? packCandles(rounded) : null;
    return NextResponse.json(cp ? { cp, timeRange } : { candles: rounded, timeRange }, { headers });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch chart data";
    return NextResponse.json({ error: message }, { status: 404 });
  }
}
