import { fetchLiveQuotes } from "./yahoo-quote";
import { resolveSymbol } from "./symbol";
import { fundNav } from "./fund";
import { fetchFx } from "./valuation-currency";
import { cloudConfig, readRows } from "./cloud-store";

/** มูลค่ารวมของทุกพอร์ตในหน้าปรับพอร์ต (ราคาสด) — ใช้ทั้ง /api/portfolio-summary และบันทึกรายวัน */
export type Asset = { name?: string; kind?: string; group?: string; shares?: number; avgCost?: number; navManual?: { nav: number; date: string } };
type IndexData = { list?: { id: string; name: string; cur?: string }[]; deleted?: string[]; fx?: string };
export type Deposit = { id: string; at: number; thb: number; cancel?: string };
type PfData = { portfolio?: Asset[]; deposits?: Deposit[] };

export const isCash = (a: Asset) => a.kind === "cash" || /^(USD|THB|CASH|เงินสด)$/i.test(String(a.name ?? ""));

export type PortfolioTotal = { id: string; name: string; cur: "USD" | "THB"; invested: number; cost: number; cash: number; investedThb: number | null; costThb: number | null; cashThb: number | null; missing: string[];
  /** เงินลงทุนเพิ่ม (เติมเงินสด · บาท) ล่าสุด → ลงทุนแมนบันทึกเป็นรายการลงทุน */
  deposits: Deposit[];
  /** เคยบันทึกเติม/ถอนในพอร์ตนี้ (แม้ถอนคืนหมดแล้ว) → ลงทุนแมนจะเทียบและลบรายการที่ถูกถอนคืน */
  hasLedger: boolean };
export type PortfolioSummary = { at: number; usdThb: number | null; usdThbMid: number | null; fxMode: "dime" | "mid"; portfolios: PortfolioTotal[]; total: { investedThb: number; cashThb: number; costThb: number }; holdings: { symbol: string; market: "US" | "TH" }[] };

/** รายการเติมเงินที่ยังเหลือจริง: การถอนหักล้างรายการเติมล่าสุดก่อน (เติมผิด/ถอนคืน → ไม่ถูกนับ) */
export function effectiveDeposits(ledger: Deposit[]): Deposit[] {
  const stack: Deposit[] = [];
  const cancelled = new Set(ledger.filter(x => x && x.cancel).map(x => x.cancel));
  for (const d of [...ledger].filter(x => x && x.id && !x.cancel && !cancelled.has(x.id) && Number.isFinite(x.thb) && x.thb !== 0).sort((a, b) => a.at - b.at)) {
    if (d.thb > 0) { stack.push({ ...d }); continue; }
    let w = -d.thb;
    while (w > 0.004 && stack.length) {
      const last = stack[stack.length - 1];
      if (last.thb <= w + 0.004) { w -= last.thb; stack.pop(); }
      else { last.thb = Math.round((last.thb - w) * 100) / 100; w = 0; }
    }
  }
  return stack;
}

export async function loadPortfolios() {
  const c = cloudConfig();
  if (!c) throw new Error("ยังไม่ได้ตั้งค่าการซิงค์พอร์ต");
  const sync = c.sync;
  const [indexRow] = await readRows<IndexData>([`${sync}__portfolios`]);
  const deleted = new Set(indexRow?.data?.deleted ?? []);
  const list = (indexRow?.data?.list ?? [{ id: "main", name: "พอร์ตหลัก" }]).filter(p => p.id && !deleted.has(p.id));
  if (!list.some(p => p.id === "main") && !deleted.has("main")) list.unshift({ id: "main", name: "พอร์ตหลัก" });
  const keyOf = (id: string) => (id === "main" ? sync : `${sync}__pf_${id}`);
  const data = await readRows<PfData>(list.map(p => keyOf(p.id)));
  const byKey = new Map(data.map(r => [r.sync_key, r.data?.portfolio ?? []]));
  const depByKey = new Map(data.map(r => [r.sync_key, Array.isArray(r.data?.deposits) ? r.data!.deposits! : []]));
  const pfs = list.map(p => ({ ...p, cur: (p.cur === "THB" ? "THB" : "USD") as "USD" | "THB", assets: (byKey.get(keyOf(p.id)) ?? []).filter(a => (a.shares ?? 0) > 0), deposits: effectiveDeposits(depByKey.get(keyOf(p.id)) ?? []).slice(-50), hasLedger: (depByKey.get(keyOf(p.id)) ?? []).length > 0 }));
  return { pfs, fx: indexRow?.data?.fx };
}

/** ตัวย่อหุ้น US (WDC, BRK.B) · หุ้นไทยลงท้าย .BK · นอกนั้น = รหัสกองทุนไทย */
const US_TICKER = /^[A-Z]{1,5}([.-][A-Z]{1,2})?$/;
const isThStock = (s: string) => /\.BK$/i.test(s);
/** สินทรัพย์ที่น่าจะเป็นหุ้น (ใช้คัดหุ้นไปแจ้งเตือน/วิเคราะห์ ไม่เอากองทุน) */
export const isStockLike = (name: string) => { const s = String(name).toUpperCase(); return isThStock(s) || US_TICKER.test(s); };

/** หุ้นที่ถืออยู่ทุกพอร์ต (กติกาเดียวกับการหาราคา): หุ้นไทย .BK ทุกพอร์ต · ตัวย่อหุ้น US เฉพาะพอร์ตหุ้น (พอร์ตบาท = กองทุน) */
export function heldStocks(pfs: { cur: "USD" | "THB"; assets: Asset[] }[]): { symbol: string; market: "US" | "TH" }[] {
  const out = new Set<string>();
  for (const p of pfs) for (const a of p.assets) {
    if (isCash(a) || !a.name) continue;
    const n = String(a.name).trim().toUpperCase();
    if (isThStock(n) || (p.cur !== "THB" && US_TICKER.test(n))) out.add(n);
  }
  return [...out].map(n => ({ symbol: n.replace(/\.BK$/, ""), market: /\.BK$/.test(n) ? "TH" as const : "US" as const }));
}

export async function computeSummary(): Promise<PortfolioSummary> {
  const { pfs, fx: fxPref } = await loadPortfolios();
  // พอร์ตผสมได้: แยกตามหน้าตารหัส · ในพอร์ตกองทุน รหัสคล้ายหุ้น US ถือเป็นกองทุนก่อน · พอร์ตหุ้นถือเป็นหุ้นก่อน (ไม่พบราคาค่อยลองอีกแบบ)
  const names = (p: (typeof pfs)[number]) => p.assets.filter(a => !isCash(a) && a.name).map(a => String(a.name).toUpperCase());
  const stockFirst = new Set<string>(), fundFirst = new Set<string>();
  for (const p of pfs) for (const n of names(p)) {
    if (isThStock(n)) stockFirst.add(n);
    else if (!US_TICKER.test(n)) fundFirst.add(n);
    else (p.cur === "THB" ? fundFirst : stockFirst).add(n);
  }
  const qid = (s: string) => resolveSymbol(s, isThStock(s) ? "TH" : "US").toUpperCase();
  const getQuotes = async (syms: string[]) => {
    const out = new Map<string, number>();
    if (!syms.length) return out;
    const qs = await fetchLiveQuotes(syms.map(s => resolveSymbol(s, isThStock(s) ? "TH" : "US")).filter(Boolean)).catch(() => []);
    const by = new Map(qs.map(q => [q.symbol.toUpperCase(), q.price]));
    for (const s of syms) { const v = by.get(qid(s)); if (v) out.set(s, v); }
    return out;
  };
  // NAV ที่ผู้ใช้กรอกเองในหน้าปรับพอร์ต (ตอนแหล่งข้อมูลทางการค้าง) → ใช้เมื่อวันที่ใหม่กว่าค่าทางการ
  const manual = new Map<string, { nav: number; date: string }>();
  for (const p of pfs) for (const a of p.assets) {
    const m = a.navManual;
    if (a.name && m && m.nav > 0 && typeof m.date === "string") {
      const k = String(a.name).toUpperCase(), prev = manual.get(k);
      if (!prev || m.date > prev.date) manual.set(k, m);
    }
  }
  const getNavs = async (codes: string[]) => {
    const out = new Map<string, number>();
    const navs = await Promise.all(codes.map(c => fundNav(c).catch(() => null)));
    codes.forEach((c, i) => {
      const n = navs[i], m = manual.get(c);
      if (m && (!n?.nav || !n.date || m.date > n.date)) out.set(c, m.nav);
      else if (n?.nav) out.set(c, n.nav);
    });
    return out;
  };
  const [q1, n1, fx] = await Promise.all([getQuotes([...stockFirst]), getNavs([...fundFirst]), fetchFx("USD", "THB")]);
  // รอบสอง: รหัสคล้ายหุ้น US ที่ไม่พบราคาแบบแรก → ลองอีกแบบ
  const [q2, n2] = await Promise.all([
    getQuotes([...fundFirst].filter(s => !n1.has(s) && US_TICKER.test(s))),
    getNavs([...stockFirst].filter(s => !q1.has(s) && !isThStock(s))),
  ]);
  /** ราคา + สกุลของแต่ละตัว: หุ้น US = USD · หุ้นไทย/กองทุน = THB */
  const priceOf = (s: string): { px: number; cur: "USD" | "THB" } | null => {
    const nav = n1.get(s) ?? n2.get(s);
    const q = q1.get(s) ?? q2.get(s);
    if (fundFirst.has(s) && nav) return { px: nav, cur: "THB" };
    if (q) return { px: q, cur: isThStock(s) ? "THB" : "USD" };
    if (nav) return { px: nav, cur: "THB" };
    return null;
  };
  const usSymbols = [...stockFirst].filter(s => q1.has(s));
  // เรตเดียวกับหน้าปรับพอร์ต: แบบ Dime = อัตรากลางหัก 0.18% (ค่าเริ่มต้น)
  const fxMode = fxPref === "mid" ? "mid" : "dime";
  const usdThbMid = fx?.rate ?? null;
  const usdThb = usdThbMid != null ? usdThbMid * (fxMode === "dime" ? 1 - 0.0018 : 1) : null;
  /** ตัวคูณจากสกุลของตัวนั้น → สกุลของพอร์ต · null = ยังไม่มีเรต */
  const conv = (from: "USD" | "THB", to: "USD" | "THB") => (from === to ? 1 : usdThb ? (to === "USD" ? 1 / usdThb : usdThb) : null);

  const portfolios: PortfolioTotal[] = pfs.map(p => {
    let invested = 0, cost = 0, cash = 0;
    const missing: string[] = [];
    for (const a of p.assets) {
      const shares = a.shares ?? 0;
      if (isCash(a)) {
        // เงินสดบาทในพอร์ต USD: จำนวนเป็นบาท → แปลงเป็น USD ก่อน (เดี๋ยวคูณเรตกลับเป็นบาทด้านล่าง)
        const thbInUsdPf = p.cur === "USD" && /^THB$/i.test(String(a.name ?? ""));
        cash += thbInUsdPf ? (usdThb ? shares / usdThb : 0) : shares;
        continue;
      }
      const sym = String(a.name).toUpperCase();
      const pr = priceOf(sym), k = pr ? conv(pr.cur, p.cur) : null;
      if (!pr || k == null) { missing.push(sym); continue; }
      invested += shares * pr.px * k;
      cost += shares * (a.avgCost ?? 0) * k;
    }
    const toThb = p.cur === "THB" ? 1 : usdThb;
    const thb = (n: number) => (toThb ? Math.round(n * toThb * 100) / 100 : null);
    return { id: p.id, name: p.name, cur: p.cur, invested, cost, cash, investedThb: thb(invested), costThb: thb(cost), cashThb: thb(cash), missing, deposits: p.deposits, hasLedger: p.hasLedger };
  });
  const sum = (k: "investedThb" | "cashThb" | "costThb") => portfolios.reduce((s, p) => s + (p[k] ?? 0), 0);
  const holdings = usSymbols.map(s => ({ symbol: s.toUpperCase().replace(/\.BK$/i, ""), market: (/\.BK$/i.test(s) ? "TH" : "US") as "US" | "TH" }));
  return { at: Date.now(), usdThb, usdThbMid, fxMode, portfolios, total: { investedThb: sum("investedThb"), cashThb: sum("cashThb"), costThb: sum("costThb") }, holdings };
}
