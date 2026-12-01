import { fetchLiveQuotes } from "./yahoo-quote";
import { resolveSymbol } from "./symbol";
import { fundNav } from "./fund";
import { fetchFx } from "./valuation-currency";
import { cloudConfig, readRows } from "./cloud-store";

/** มูลค่ารวมของทุกพอร์ตในหน้าปรับพอร์ต (ราคาสด) — ใช้ทั้ง /api/portfolio-summary และบันทึกรายวัน */
export type Asset = { name?: string; kind?: string; group?: string; shares?: number; avgCost?: number };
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

export async function computeSummary(): Promise<PortfolioSummary> {
  const { pfs, fx: fxPref } = await loadPortfolios();
  const usSymbols = [...new Set(pfs.filter(p => p.cur === "USD").flatMap(p => p.assets.filter(a => !isCash(a)).map(a => String(a.name))))];
  const fundCodes = [...new Set(pfs.filter(p => p.cur === "THB").flatMap(p => p.assets.filter(a => !isCash(a)).map(a => String(a.name))))];
  const [quotes, navs, fx] = await Promise.all([
    fetchLiveQuotes(usSymbols.map(s => resolveSymbol(s, /\.BK$/i.test(s) ? "TH" : "US")).filter(Boolean)).catch(() => []),
    Promise.all(fundCodes.map(c => fundNav(c).catch(() => null))),
    fetchFx("USD", "THB"),
  ]);
  const price = new Map<string, number>();
  for (const q of quotes) price.set(q.symbol.toUpperCase(), q.price);
  fundCodes.forEach((c, i) => { if (navs[i]) price.set(c.toUpperCase(), navs[i]!.nav); });
  // เรตเดียวกับหน้าปรับพอร์ต: แบบ Dime = อัตรากลางหัก 0.18% (ค่าเริ่มต้น)
  const fxMode = fxPref === "mid" ? "mid" : "dime";
  const usdThbMid = fx?.rate ?? null;
  const usdThb = usdThbMid != null ? usdThbMid * (fxMode === "dime" ? 1 - 0.0018 : 1) : null;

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
      const px = price.get(p.cur === "USD" ? resolveSymbol(sym, /\.BK$/i.test(sym) ? "TH" : "US").toUpperCase() : sym);
      if (!px) { missing.push(sym); continue; }
      invested += shares * px;
      cost += shares * (a.avgCost ?? 0);
    }
    const toThb = p.cur === "THB" ? 1 : usdThb;
    const thb = (n: number) => (toThb ? Math.round(n * toThb * 100) / 100 : null);
    return { id: p.id, name: p.name, cur: p.cur, invested, cost, cash, investedThb: thb(invested), costThb: thb(cost), cashThb: thb(cash), missing, deposits: p.deposits, hasLedger: p.hasLedger };
  });
  const sum = (k: "investedThb" | "cashThb" | "costThb") => portfolios.reduce((s, p) => s + (p[k] ?? 0), 0);
  const holdings = usSymbols.map(s => ({ symbol: s.toUpperCase().replace(/\.BK$/i, ""), market: (/\.BK$/i.test(s) ? "TH" : "US") as "US" | "TH" }));
  return { at: Date.now(), usdThb, usdThbMid, fxMode, portfolios, total: { investedThb: sum("investedThb"), cashThb: sum("cashThb"), costThb: sum("costThb") }, holdings };
}
