/* DR (Depositary Receipt) ในตลาดไทย เช่น NVDA01, AAPL80, BABA80
 * ราคา/กราฟ/แนวรับ/Stage ใช้ของ DR เอง (บาท) · ข้อมูลพื้นฐาน/เป้านักวิเคราะห์/งบ ใช้ของหุ้นแม่ฝั่ง US
 * ค่าที่เป็น "ราคาต่อหุ้น" (มูลค่ายุติธรรม, เป้า, EPS) แปลงด้วยอัตรา DR ÷ หุ้นแม่ ณ ราคาล่าสุด (รวมค่าเงินและอัตราส่วน DR แล้ว)
 * ค่าที่เป็น % หรือสัดส่วน (P/E, upside, ปันผล %) ใช้ได้ตรง ๆ */
import type { FairValueResult, StockData } from "./types";

/** ตัวย่อหุ้นแม่ของ DR (ตลาดไทย ลงท้ายด้วยเลข 2 หลัก) · null = ไม่ใช่ DR */
export function drUnderlying(symbol: string, market: "TH" | "US"): string | null {
  if (market !== "TH") return null;
  const m = symbol.toUpperCase().replace(/\.BK$/, "").match(/^([A-Z]{1,6})(\d{2})$/);
  return m ? m[1] : null;
}

const firstWord = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").trim().split(/\s+/)[0] ?? "";

/** ชื่อบริษัทตรงกันไหม (กันจับคู่ผิดตัว เช่น DR ของหุ้นฮ่องกง/ญี่ปุ่นที่ตัวย่อชนกับหุ้น US) */
export function sameCompany(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = firstWord(a), y = firstWord(b);
  return x.length >= 2 && x === y;
}

/** ไม่มีหุ้นแม่ให้เทียบ → ซ่อนตัวเลขพื้นฐานที่ผิดหน่วย (เช่น P/E 0.05) */
function blankFundamentals(fv: FairValueResult): FairValueResult {
  return {
    ...fv,
    fairValue: null, fairValueLow: null, fairValueHigh: null, modelFairValue: null, peReference: null,
    upsidePercent: null, upsideLowPercent: null, upsideHighPercent: null, peReferenceUpsidePercent: null,
    analystTarget: null, analystRange: null, analystUpsidePercent: null, modelRange: null, modelCount: 0, models: [],
    trailingPE: null, forwardPE: null, trailingEps: null, forwardEps: null, historicalPE: null, marketCap: null,
    fcfYieldPercent: null, verdict: "unknown", source: "unknown", confidence: "unavailable",
  };
}

export interface DrInfo { underlying: string; ratio: number | null; matched: boolean }

/** รวมข้อมูล DR (ราคา) กับหุ้นแม่ (พื้นฐาน) */
export function mergeDr(dr: StockData, us: StockData | null, underlying: string): StockData & { dr: DrInfo } {
  if (!us || !sameCompany(dr.longName, us.longName) || !(us.lastClose > 0) || !(dr.lastClose > 0)) {
    return { ...dr, fairValue: blankFundamentals(dr.fairValue), deep: dr.deep ? { ...dr.deep, pe: null, ps: null } : dr.deep, dr: { underlying, ratio: null, matched: false } };
  }
  const r = dr.lastClose / us.lastClose;
  const px = (v: number | null | undefined) => (v != null && Number.isFinite(v) ? v * r : null);
  const rng = (x: { low: number; high: number } | null) => (x ? { low: x.low * r, high: x.high * r } : null);
  const u = us.fairValue;
  const fairValue: FairValueResult = {
    ...u,
    fairValue: px(u.fairValue), fairValueLow: px(u.fairValueLow), fairValueHigh: px(u.fairValueHigh),
    modelFairValue: px(u.modelFairValue), peReference: px(u.peReference),
    analystTarget: px(u.analystTarget), analystRange: rng(u.analystRange), modelRange: rng(u.modelRange),
    trailingEps: px(u.trailingEps), forwardEps: px(u.forwardEps),
    // ราคาจริงของ DR: ช่วง 52 สัปดาห์และปันผลเป็นของ DR เอง (ปันผล DR จ่ายต่างจากหุ้นแม่)
    range52w: dr.fairValue.range52w, dividendRate: dr.fairValue.dividendRate, dividendYieldPercent: dr.fairValue.dividendYieldPercent,
    marketCap: null,
    models: (u.models ?? []).map(m => ({ ...m, low: m.low * r, base: m.base * r, high: m.high * r })),
  };
  return {
    ...dr,
    fairValue,
    company: us.company ?? dr.company,
    // วันประกาศงบตามหุ้นแม่ · วัน XD ของ DR ไม่ตรงกับหุ้นแม่ → ใช้ของ DR ถ้ามี
    events: us.events || dr.events ? {
      earningsDate: us.events?.earningsDate ?? null,
      earningsEstimate: us.events?.earningsEstimate ?? false,
      exDividendDate: dr.events?.exDividendDate ?? null,
    } : null,
    deep: us.deep ? { ...us.deep, dividends: dr.deep?.dividends ?? null } : dr.deep,
    dr: { underlying, ratio: r, matched: true },
  };
}
