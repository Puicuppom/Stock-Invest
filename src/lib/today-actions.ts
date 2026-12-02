/* "วันนี้ทำอะไรดี": รวมเป้าสัดส่วนพอร์ต + ราคาสด + คะแนนหุ้น + แนวรับ/ต้าน → คำสั่งสั้น ๆ
 * อ่านพอร์ตจากเครื่อง (ข้อมูลเดียวกับหน้าปรับพอร์ต) · เป็นเครื่องมือช่วยคิด ไม่ใช่คำแนะนำการลงทุน */
import type { ChipSignal } from "@/hooks/useSrWatchlistTags";
import type { SrHit } from "./sr-levels";

export interface PfAsset { name: string; shares: number; avgCost: number; target: number; kind?: string }
export interface TodayItem { id: string; symbol: string; why: string; amount?: number; score?: number | null; /** พอร์ตที่เรื่องนี้อยู่ (เมื่อรวมหลายพอร์ต) */ pf?: { id: string; name: string } }
export interface TodayPlan { pfName: string; buy: TodayItem[]; trim: TodayItem[]; review: TodayItem[]; hold: number; watch: TodayItem[]; total: number }

const CASH_NAMES = new Set(["USD", "THB", "CASH", "เงินสด"]);
const isCash = (a: PfAsset) => a.kind === "cash" || CASH_NAMES.has(String(a.name).toUpperCase());
/** เรต ฿/USD ที่หน้าปรับพอร์ตจำไว้ (เรตแบบ Dime) · 0 = ยังไม่มี */
function fxRate(): number {
  try { const m = Number(localStorage.getItem("fxMid:v1")); return m > 0 ? m * (1 - 0.0018) : 0; } catch { return 0; }
}
/** มูลค่าเงินสดเป็น USD: เงินสดบาท (THB) แปลงตามเรต */
const cashUsd = (a: PfAsset) => {
  const n = Math.max(0, a.shares || 0);
  if (String(a.name).toUpperCase() !== "THB") return n;
  const fx = fxRate();
  return fx > 0 ? n / fx : 0;
};

/** พอร์ตที่เปิดล่าสุดในหน้าปรับพอร์ต (เฉพาะพอร์ตหุ้น USD) */
export function readPortfolio(): { name: string; assets: PfAsset[] } | null {
  try {
    const idx = JSON.parse(localStorage.getItem("rbPortfolioIndex") || "null") as { list?: { id: string; name: string; cur?: string }[] } | null;
    const list = idx?.list?.length ? idx.list : [{ id: "main", name: "พอร์ตหลัก" }];
    const usd = list.filter(p => p.cur !== "THB");
    if (!usd.length) return null;
    const active = localStorage.getItem("rbActivePortfolio");
    const pf = usd.find(p => p.id === active) ?? usd[0];
    const key = pf.id === "main" ? "myPortfolio" : `pf:${pf.id}:myPortfolio`;
    const assets = JSON.parse(localStorage.getItem(key) || "null") as PfAsset[] | null;
    if (!Array.isArray(assets) || !assets.length) return null;
    return { name: pf.name || "พอร์ตหลัก", assets };
  } catch { return null; }
}

/** ทุกพอร์ตหุ้น (USD) ที่มีสินทรัพย์ → แจ้งเตือนได้ครบไม่ว่ากำลังเปิดพอร์ตไหน */
export function readAllPortfolios(): { id: string; name: string; assets: PfAsset[] }[] {
  try {
    const idx = JSON.parse(localStorage.getItem("rbPortfolioIndex") || "null") as { list?: { id: string; name: string; cur?: string }[] } | null;
    const list = idx?.list?.length ? idx.list : [{ id: "main", name: "พอร์ตหลัก" }];
    const active = localStorage.getItem("rbActivePortfolio") || "main";
    // "พอร์ตหลัก" ตั้งต้นที่ลบไม่ได้: ถ้ายังไม่ได้เปลี่ยนชื่อและมีพอร์ตอื่นแล้ว = ไม่ได้ใช้จริง (อาจมีข้อมูลเก่าค้าง) → ไม่เตือน
    const placeholderMain = (p: { id: string; name: string }) => p.id === "main" && (!p.name || p.name === "พอร์ตหลัก") && list.length > 1 && active !== "main";
    return list.filter(p => p.cur !== "THB" && !placeholderMain(p)).flatMap(p => {
      const key = p.id === "main" ? "myPortfolio" : `pf:${p.id}:myPortfolio`;
      const assets = JSON.parse(localStorage.getItem(key) || "null") as PfAsset[] | null;
      return Array.isArray(assets) && assets.length ? [{ id: p.id, name: p.name || "พอร์ตหลัก", assets }] : [];
    });
  } catch { return []; }
}

/* พอร์ตผสม: กองทุนไทย (ราคา NAV บาท) และหุ้นไทย (.BK ราคาบาท) ในพอร์ตดอลลาร์ → แปลงเป็น USD ตามเรต */
const US_TICKER = /^[A-Z]{1,5}([.-][A-Z]{1,2})?$/;
let navMemo: { at: number; map: Record<string, { price?: number; navDate?: string }> } | null = null;
function navCache() {
  if (navMemo && Date.now() - navMemo.at < 5000) return navMemo.map;
  let map: Record<string, { price?: number; navDate?: string }> = {};
  try { map = JSON.parse(localStorage.getItem("priceCache:v1") || "{}") || {}; } catch { map = {}; }
  navMemo = { at: Date.now(), map };
  return map;
}
/** กองทุนไทย: เคยได้ราคาเป็น NAV หรือรหัสไม่ใช่หน้าตาหุ้น */
export const isFundAsset = (a: PfAsset) => {
  if (isCash(a)) return false;
  const s = String(a.name).toUpperCase();
  if (s.endsWith(".BK")) return false;
  return !US_TICKER.test(s) || !!navCache()[a.name]?.navDate || !!navCache()[s]?.navDate;
};
/** มูลค่าเป็น USD ของสินทรัพย์ 1 ตัว (ไม่มีราคา → ใช้ทุน · ยังไม่มีเรต = 0 สำหรับตัวเงินบาท) */
export function assetValueUsd(a: PfAsset, price: (id: string) => number | null): number {
  if (isCash(a)) return cashUsd(a);
  const sh = a.shares || 0;
  if (isFundAsset(a)) {
    const c = navCache()[a.name] ?? navCache()[String(a.name).toUpperCase()];
    const fx = fxRate();
    return fx > 0 ? sh * (c?.price || a.avgCost || 0) / fx : 0;
  }
  const v = sh * (price(symId(a.name)) ?? a.avgCost ?? 0);
  if (!String(a.name).toUpperCase().endsWith(".BK")) return v;
  const fx = fxRate();
  return fx > 0 ? v / fx : 0;
}

const symId = (name: string) => {
  const s = String(name).toUpperCase();
  return s.endsWith(".BK") ? `${s.slice(0, -3)}::TH` : `${s}::US`;
};
/** id หุ้นที่พอร์ตนี้ถือ (ไม่นับเงินสด) */
export const heldIds = (pf: { assets: PfAsset[] }) => pf.assets.filter(a => !isCash(a) && !isFundAsset(a) && (a.shares ?? 0) > 0).map(a => symId(a.name));
/** พอร์ตนี้ถือหุ้น id อยู่ไหม */
export const holdsStock = (pf: { assets: PfAsset[] }, id: string) => pf.assets.some(a => !isCash(a) && !isFundAsset(a) && symId(a.name) === id);
const near = (hits: SrHit[] | undefined, kind: SrHit["kind"]) => (hits ?? []).find(h => h.kind === kind) ?? null;

export function buildTodayPlan(
  pf: { name: string; assets: PfAsset[] },
  price: (id: string) => number | null,
  signals: Record<string, ChipSignal>,
  tags: Record<string, SrHit[]>,
  watchIds: string[],
): TodayPlan | null {
  // กองทุนไทยนับรวมมูลค่าพอร์ต แต่ไม่มีสัญญาณหุ้น → ไม่ออกคำสั่งซื้อ/ขาย
  const rows = pf.assets.map(a => ({ a, cash: isCash(a), id: isCash(a) || isFundAsset(a) ? "" : symId(a.name), value: assetValueUsd(a, price) }));
  const total = rows.reduce((s, r) => s + r.value, 0);
  if (!(total > 0)) return null;
  const cash = rows.filter(r => r.cash).reduce((s, r) => s + r.value, 0);
  const plan: TodayPlan = { pfName: pf.name, buy: [], trim: [], review: [], hold: 0, watch: [], total };
  const held = new Set<string>();

  for (const r of rows) {
    if (!r.id) continue;
    held.add(r.id);
    const sym = r.id.split("::")[0];
    const w = (r.value / total) * 100, t = Number(r.a.target) || 0;
    const sig = signals[r.id], score = sig?.score ?? null;
    const sup = near(tags[r.id], "support"), res = near(tags[r.id], "resistance");
    const gap = t - w;
    const stage = sig?.stage ?? null;
    if (score != null && score < 3 && sig?.trend === "down") {
      plan.review.push({ id: r.id, symbol: sym, score, why: `คะแนน ${score.toFixed(1)} และแนวโน้มขาลง · ทบทวนว่ายังอยากถือไหม` });
    } else if (stage === 4 && t > 0 && gap >= 2) {
      // ต่ำกว่าเป้าแต่ยังเป็นขาลง → ยังไม่เติม รอตั้งฐานก่อน
      plan.review.push({ id: r.id, symbol: sym, score, why: `Stage 4 ขาลง · ต่ำกว่าเป้า ${gap.toFixed(1)}% แต่รอตั้งฐานก่อนเติม` });
    } else if (t > 0 && ((gap >= 2 && (sup || (score != null && score >= 6.5))) || (gap >= 5 && (score == null || score >= 5) && sig?.trend !== "down"))) {
      // ต่ำกว่าเป้า + (ใกล้แนวรับ หรือ คะแนนดี) · หรือต่ำกว่าเป้ามากและหุ้นไม่แย่ → ทยอยเติม
      const amt = Math.round((gap / 100) * total);
      const reason = sup ? `ใกล้แนวรับ ${sup.price.toFixed(2)}` : score != null && score >= 6.5 ? `คะแนนดี ${score.toFixed(1)}` : "ต่ำกว่าเป้ามาก ทยอยเติม";
      plan.buy.push({ id: r.id, symbol: sym, score, amount: cash > 0 ? Math.min(amt, Math.round(cash)) : amt,
        why: `${reason} · ต่ำกว่าเป้า ${gap.toFixed(1)}%` });
    } else if (t > 0 && -gap >= 3 && (res || stage === 3 || (score != null && score <= 4.5))) {
      plan.trim.push({ id: r.id, symbol: sym, score, amount: Math.round((-gap / 100) * total),
        why: `${res ? `ชนแนวต้าน ${res.price.toFixed(2)}` : stage === 3 ? "Stage 3 ยอด" : `คะแนนต่ำ ${score!.toFixed(1)}`} · เกินเป้า ${(-gap).toFixed(1)}%` });
    } else plan.hold++;
  }
  plan.buy.sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
  plan.trim.sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));

  // หุ้นที่ยังไม่มีในพอร์ต แต่คะแนนสูงและใกล้แนวรับ → น่าจับตา (สูงสุด 2 ตัว)
  plan.watch = watchIds
    .filter(id => !held.has(id) && (signals[id]?.score ?? 0) >= 7 && signals[id]?.stage !== 4 && near(tags[id], "support"))
    .sort((a, b) => (signals[b]?.score ?? 0) - (signals[a]?.score ?? 0))
    .slice(0, 2)
    .map(id => ({ id, symbol: id.split("::")[0], score: signals[id]?.score ?? null, why: `คะแนน ${signals[id]!.score!.toFixed(1)} · ใกล้แนวรับ ${near(tags[id], "support")!.price.toFixed(2)}` }));
  return plan;
}

/** งบที่ควรเติมให้ถึงเป้าสัดส่วน (ไม่เกินเงินสด) · null = ไม่ได้ถือ / ไม่มีเป้า / เกินเป้าแล้ว */
export function suggestBudget(pf: { assets: PfAsset[] }, id: string, price: (id: string) => number | null): { amount: number; gapPct: number; cash: number } | null {
  let total = 0, cash = 0, mine: PfAsset | null = null, myVal = 0;
  for (const a of pf.assets) {
    const v = assetValueUsd(a, price);
    total += v;
    if (isCash(a)) { cash += v; continue; }
    if (!isFundAsset(a) && symId(a.name) === id) { mine = a; myVal = v; }
  }
  if (!mine || !(total > 0) || !(Number(mine.target) > 0)) return null;
  const gapPct = Number(mine.target) - (myVal / total) * 100;
  if (gapPct <= 0.5) return null;
  const amt = (gapPct / 100) * total;
  return { amount: Math.round(cash > 0 ? Math.min(amt, cash) : amt), gapPct, cash };
}
