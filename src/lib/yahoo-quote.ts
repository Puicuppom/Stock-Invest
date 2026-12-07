import { getYahooAuth, USER_AGENT } from "./yahoo-auth";

export const revalidate = 900;

interface V7QuoteRow {
  dividendYield?: number;
  trailingAnnualDividendRate?: number;
  trailingAnnualDividendYield?: number;
  regularMarketPrice?: number;
}

interface V7QuoteResponse {
  quoteResponse?: {
    result?: V7QuoteRow[];
  };
}

export interface YahooDividendFields {
  dividendYield: number | null;
  dividendRate: number | null;
}

/** v7 quote — Yahoo fills ETF distributions here when quoteSummary is empty */
export async function fetchYahooQuoteDividends(
  resolvedSymbol: string
): Promise<YahooDividendFields | null> {
  try {
    const { cookie, crumb } = await getYahooAuth();
    const url = new URL("https://query1.finance.yahoo.com/v7/finance/quote");
    url.searchParams.set("symbols", resolvedSymbol);
    url.searchParams.set("crumb", crumb);

    const res = await fetch(url.toString(), {
      headers: {
        "User-Agent": USER_AGENT,
        Cookie: cookie,
      },
      next: { revalidate },
    });

    if (!res.ok) return null;

    const json = (await res.json()) as V7QuoteResponse;
    const row = json.quoteResponse?.result?.[0];
    if (!row) return null;

    return normalizeV7Dividends(row);
  } catch {
    return null;
  }
}

function normalizeV7Dividends(row: V7QuoteRow): YahooDividendFields | null {
  const price = row.regularMarketPrice ?? 0;
  let dividendYield: number | null = null;

  if (
    row.trailingAnnualDividendYield != null &&
    row.trailingAnnualDividendYield > 0
  ) {
    dividendYield = row.trailingAnnualDividendYield;
  } else if (row.dividendYield != null && row.dividendYield > 0) {
    // v7 returns percent (e.g. 2.52); quoteSummary uses decimal (0.0252)
    dividendYield =
      row.dividendYield >= 0.2 ? row.dividendYield / 100 : row.dividendYield;
  }

  let dividendRate: number | null = null;
  if (
    row.trailingAnnualDividendRate != null &&
    row.trailingAnnualDividendRate > 0
  ) {
    dividendRate = row.trailingAnnualDividendRate;
  } else if (dividendYield != null && price > 0) {
    dividendRate = price * dividendYield;
  }

  if (dividendYield == null && dividendRate == null) return null;

  return { dividendYield, dividendRate };
}

/** ราคานอกเวลาทำการ (หุ้นสหรัฐ) — เทียบกับราคาปิดของช่วงปกติล่าสุด */
export interface ExtendedQuote {
  /** night = รอบกลางคืน (เริ่ม 6 ธ.ค. 2569: อา.–พฤ. 21:00–03:55 ET) */
  session: "pre" | "post" | "night";
  price: number;
  changePercent: number;
  /** unix วินาที */
  time: number;
}

interface V7ExtRow {
  marketState?: string;
  regularMarketPrice?: number;
  regularMarketTime?: number;
  preMarketPrice?: number;
  preMarketTime?: number;
  postMarketPrice?: number;
  postMarketTime?: number;
  /** รอบกลางคืน: ชื่อฟิลด์ตามแบบ pre/post ของ Yahoo (ยังไม่ส่งมา ณ 7 ธ.ค. 2569) */
  overnightMarketPrice?: number;
  overnightMarketTime?: number;
  regularMarketPreviousClose?: number;
  /** เปลี่ยนแปลงรวมทุกรอบจากราคาปิดวันก่อน — ช่วงรอบกลางคืน (สถานะ PREPRE) = ราคากลางคืนล่าสุด − ราคาปิดวันก่อน
   *  (7 ธ.ค. 2569: NVDA 150.57 − 13.67 = 136.90 ตรงกับ "Overnight 136.92" บนเว็บ Yahoo) */
  fulldayChange?: number;
}

export async function fetchExtendedQuote(resolvedSymbol: string): Promise<ExtendedQuote | null> {
  try {
    const { cookie, crumb } = await getYahooAuth();
    const url = new URL("https://query1.finance.yahoo.com/v7/finance/quote");
    url.searchParams.set("symbols", resolvedSymbol);
    url.searchParams.set("crumb", crumb);
    const res = await fetch(url.toString(), {
      headers: { "User-Agent": USER_AGENT, Cookie: cookie },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const row = ((await res.json()) as { quoteResponse?: { result?: V7ExtRow[] } }).quoteResponse?.result?.[0];
    return row ? pickExtended(row) : null;
  } catch {
    return null;
  }
}

export function pickExtended(row: V7ExtRow, nowSec = Date.now() / 1000): ExtendedQuote | null {
  const base = row.regularMarketPrice, baseTime = row.regularMarketTime ?? 0;
  if (!base || base <= 0) return null;
  const state = row.marketState ?? "";
  if (state === "REGULAR") return null;
  const make = (session: ExtendedQuote["session"], price?: number, time?: number): ExtendedQuote | null =>
    price != null && price > 0 && time != null && time > baseTime && nowSec - time < 16 * 3600
      ? { session, price, changePercent: (price / base - 1) * 100, time }
      : null;
  // ไม่ผูกกับชื่อสถานะ/เวลาตายตัว: เลือกราคานอกเวลาที่ "ใหม่กว่าราคาปิด" และล่าสุดที่สุด
  // → ตลาดเปลี่ยนเวลาเปิดปิด เวลาฤดูร้อน หรือเพิ่มรอบใหม่ ก็ยังแสดงถูก
  // รอบกลางคืน: Yahoo ยังไม่มีช่องราคาโดยตรง → คิดจาก fulldayChange ตอนสถานะ PREPRE (ไม่มีเวลาซื้อขาย → ถือว่าล่าสุด)
  let nightPrice = row.overnightMarketPrice, nightTime = row.overnightMarketTime;
  const prev = row.regularMarketPreviousClose;
  if (nightPrice == null && state === "PREPRE" && prev && prev > 0 && Number.isFinite(row.fulldayChange)) {
    const p = Math.round((prev + row.fulldayChange!) * 10000) / 10000;
    // เท่าราคาหลังปิดพอดี = ยังไม่มีซื้อขายกลางคืน (ตัวเลขคือราคาหลังปิดเดิม)
    if (!(row.postMarketPrice && Math.abs(p - row.postMarketPrice) < 1e-6) && Math.abs(p - base) > 1e-6) { nightPrice = p; nightTime = nowSec; }
  }
  const all = [make("pre", row.preMarketPrice, row.preMarketTime), make("post", row.postMarketPrice, row.postMarketTime), make("night", nightPrice, nightTime)]
    .filter((x): x is ExtendedQuote => x != null);
  return all.sort((a, b) => b.time - a.time)[0] ?? null;
}

/** ข้อมูลดิบจาก Yahoo (ไว้ตรวจฟิลด์ใหม่ เช่น รอบซื้อขายกลางคืน) */
export async function yahooRaw(symbol: string, fields?: string): Promise<{ quote: unknown; chart: unknown; price: unknown }> {
  const { cookie, crumb } = await getYahooAuth();
  const q = new URL("https://query1.finance.yahoo.com/v7/finance/quote");
  q.searchParams.set("symbols", symbol); q.searchParams.set("crumb", crumb);
  if (fields) q.searchParams.set("fields", fields);
  const quote = await fetch(q.toString(), { headers: { "User-Agent": USER_AGENT, Cookie: cookie }, cache: "no-store", signal: AbortSignal.timeout(6000) }).then(r => r.json()).catch(e => String(e));
  const qs = new URL(`https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}`);
  qs.searchParams.set("modules", "price"); qs.searchParams.set("crumb", crumb);
  const price = await fetch(qs.toString(), { headers: { "User-Agent": USER_AGENT, Cookie: cookie }, cache: "no-store", signal: AbortSignal.timeout(6000) }).then(r => r.json()).catch(e => String(e)) as { quoteSummary?: { result?: { price?: unknown }[] } };
  const c = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=5m&range=2d&includePrePost=true`;
  const chartJ = await fetch(c, { headers: { "User-Agent": USER_AGENT }, cache: "no-store", signal: AbortSignal.timeout(6000) }).then(r => r.json()).catch(e => String(e)) as { chart?: { result?: { meta?: unknown; timestamp?: number[]; indicators?: { quote?: { close?: (number | null)[] }[] } }[] } };
  const r0 = typeof chartJ === "object" ? chartJ.chart?.result?.[0] : undefined;
  const ts = r0?.timestamp ?? [], cl = r0?.indicators?.quote?.[0]?.close ?? [];
  return { price: typeof price === "object" ? price.quoteSummary?.result?.[0]?.price : price, quote: (quote as { quoteResponse?: { result?: unknown[] } })?.quoteResponse?.result?.[0] ?? quote, chart: { meta: r0?.meta, last: ts.slice(-8).map((t, i) => [new Date(t * 1000).toISOString(), cl[cl.length - 8 + i]]) } };
}

/** ราคาแบบเร็วสำหรับ Watchlist — ดึงหลายตัวในคำขอเดียว */
export interface LiveQuote {
  symbol: string;
  price: number;
  changePercent: number;
  name: string | null;
  marketState: string | null;
  /** ราคาก่อนเปิด/หลังปิด (หุ้นสหรัฐ) */
  ext: ExtendedQuote | null;
}

interface V7LiveRow extends V7ExtRow {
  symbol?: string;
  regularMarketChangePercent?: number;
  regularMarketPreviousClose?: number;
  shortName?: string;
  longName?: string;
}

export async function fetchLiveQuotes(resolvedSymbols: string[]): Promise<LiveQuote[]> {
  if (!resolvedSymbols.length) return [];
  const { cookie, crumb } = await getYahooAuth();
  const url = new URL("https://query1.finance.yahoo.com/v7/finance/quote");
  url.searchParams.set("symbols", resolvedSymbols.join(","));
  url.searchParams.set("crumb", crumb);
  const res = await fetch(url.toString(), {
    headers: { "User-Agent": USER_AGENT, Cookie: cookie },
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`quote ${res.status}`);
  const rows = ((await res.json()) as { quoteResponse?: { result?: V7LiveRow[] } }).quoteResponse?.result ?? [];
  return rows.flatMap(row => {
    const price = row.regularMarketPrice;
    if (!row.symbol || !price || price <= 0) return [];
    const prev = row.regularMarketPreviousClose;
    const changePercent = row.regularMarketChangePercent ?? (prev && prev > 0 ? (price / prev - 1) * 100 : 0);
    return [{
      symbol: row.symbol,
      price,
      changePercent,
      name: row.longName ?? row.shortName ?? null,
      marketState: row.marketState ?? null,
      ext: row.symbol.endsWith(".BK") ? null : pickExtended(row),
    }];
  });
}
