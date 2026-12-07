/* แถบสินทรัพย์หลัก (หน้าข่าวเด่น): ดัชนี ทอง น้ำมัน BTC บอนด์ ค่าเงิน — ราคาล่าสุด + กราฟเส้นวันนี้
 * ดัชนี US ใช้สัญญาซื้อขายล่วงหน้า (futures) เพราะซื้อขายเกือบ 24 ชม. → เห็นทิศทางตอนตลาดหุ้นปิด */
import { USER_AGENT } from "./yahoo-auth";

export interface MarketDef { id: string; symbol: string; name: string; unit?: "%" | "฿" | "$"; digits: number }
export interface MarketItem { id: string; name: string; price: number; change: number; changePercent: number; spark: number[]; unit?: MarketDef["unit"]; digits: number; time: number }

export const MARKETS: MarketDef[] = [
  { id: "sp500", symbol: "ES=F", name: "S&P 500", digits: 2 },
  { id: "ndx", symbol: "NQ=F", name: "Nasdaq 100", digits: 2 },
  { id: "dow", symbol: "YM=F", name: "Dow Jones", digits: 0 },
  { id: "gold", symbol: "GC=F", name: "ทองคำ", unit: "$", digits: 1 },
  { id: "btc", symbol: "BTC-USD", name: "Bitcoin", unit: "$", digits: 0 },
  { id: "oil", symbol: "CL=F", name: "น้ำมัน WTI", unit: "$", digits: 2 },
  { id: "us10y", symbol: "^TNX", name: "บอนด์ US 10 ปี", unit: "%", digits: 2 },
  { id: "vix", symbol: "^VIX", name: "VIX (ความกลัว)", digits: 2 },
  { id: "usdthb", symbol: "THB=X", name: "USD/THB", unit: "฿", digits: 2 },
  { id: "set", symbol: "^SET.BK", name: "SET", digits: 2 },
];

type ChartJson = { chart?: { result?: { meta?: { regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number; regularMarketTime?: number }; indicators?: { quote?: { close?: (number | null)[] }[] } }[] } };

/** แปลงผลกราฟ Yahoo → ราคา/เปลี่ยนแปลง/เส้นกราฟย่อ (~48 จุด) · ข้อมูลไม่พอ = null */
export function parseMarketChart(def: MarketDef, json: ChartJson): MarketItem | null {
  const r = json.chart?.result?.[0];
  const m = r?.meta;
  const closes = (r?.indicators?.quote?.[0]?.close ?? []).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const price = m?.regularMarketPrice ?? closes.at(-1);
  const prev = m?.chartPreviousClose ?? m?.previousClose;
  if (!price || !prev || prev <= 0) return null;
  const step = Math.max(1, Math.ceil(closes.length / 48));
  const spark = closes.filter((_, i) => i % step === 0 || i === closes.length - 1);
  if (spark.at(-1) !== price) spark.push(price);
  return { id: def.id, name: def.name, price, change: price - prev, changePercent: (price / prev - 1) * 100, spark: [prev, ...spark], unit: def.unit, digits: def.digits, time: m?.regularMarketTime ?? 0 };
}

export async function fetchMarkets(): Promise<MarketItem[]> {
  const rows = await Promise.all(MARKETS.map(async def => {
    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(def.symbol)}?range=1d&interval=5m`;
      const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, next: { revalidate: 60 }, signal: AbortSignal.timeout(6000) });
      return res.ok ? parseMarketChart(def, await res.json()) : null;
    } catch { return null; }
  }));
  return rows.filter((x): x is MarketItem => x != null);
}
