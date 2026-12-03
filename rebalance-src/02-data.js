/* หน้าปรับพอร์ต · ข้อมูลในเครื่อง: ราคาที่จำไว้ · เงินฝาก · รายการพอร์ต · สกุลของแต่ละตัว · มูลค่า
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */

/* ราคาล่าสุดจำไว้ในเครื่อง → เปิดหน้าแล้วเห็นตัวเลขทันที แล้วค่อยอัปเดตเป็นราคาสด */
const PRICE_CACHE_KEY = 'priceCache:v1';
/** @type {Record<string, PriceEntry & Record<string, any>>} */
let priceCache = (() => {
    try {
        const raw = JSON.parse(localStorage.getItem(PRICE_CACHE_KEY) || '{}') || {};
        const out = {}, old = Date.now() - 7 * 864e5;
        for (const [k, v] of Object.entries(raw)) if (v && v.price > 0 && (v.at || 0) > old) out[k] = { ...v, error: false };
        return /** @type {Record<string, PriceEntry & Record<string, any>>} */ (out);
    } catch { return {}; }
})();
let priceSaveTimer = 0;
function savePriceCache() {
    clearTimeout(priceSaveTimer);
    priceSaveTimer = setTimeout(() => {
        try {
            const out = {};
            for (const [k, v] of Object.entries(priceCache)) if (v && v.price > 0) out[k] = v;
            localStorage.setItem(PRICE_CACHE_KEY, JSON.stringify(out));
        } catch { /* เต็ม/ปิดไว้ → ข้าม */ }
    }, 400);
}
const PLAN_CACHE_KEY = 'planBucketCache:v1';
let planCache = (() => { try { return JSON.parse(localStorage.getItem(PLAN_CACHE_KEY) || '{}') || {}; } catch { return {}; } })();
/** @type {boolean | 'yes'} */
let priceRefetch = false;
let priceFetching = false;

/* พอร์ตย่อยที่ยังไม่มีข้อมูลในเครื่องนี้ (เช่น สร้างจากอีกเครื่อง) — เริ่มว่าง แล้วรอโหลดจากคลาวด์ */
if (activePortfolioId !== PF_MAIN_ID && !store.getItem('myPortfolio')) {
    store.setItem('deletedAssets', JSON.stringify(defaultAssets.filter(a => a.kind !== 'cash').map(a => a.name.toUpperCase())));
    store.setItem('myPortfolio', JSON.stringify(defaultAssets.filter(a => a.kind === 'cash')));
    store.setItem('strategyTargets', '2');
    store.setItem('localUpdatedAt', '0');
}

let deletedAssets = JSON.parse(store.getItem('deletedAssets') || '[]');
/* บันทึกเงินลงทุนเพิ่ม (เติมเงินสด) เป็นบาท → ส่งต่อให้ลงทุนแมนผ่าน /api/portfolio-summary
 * { id, at, thb } · ซิงค์ขึ้นคลาวด์ · รวมจากทุกเครื่องด้วย id (ไม่ซ้ำ) */
let deposits = (() => { try { const d = JSON.parse(store.getItem('deposits') || '[]'); return Array.isArray(d) ? d : []; } catch { return []; } })();
function saveDeposits() { deposits = deposits.slice(-200); store.setItem('deposits', JSON.stringify(deposits)); }
/* thb > 0 = เติม · thb < 0 = ถอน (หักล้างรายการเติมล่าสุดก่อน ตอนสรุปส่งให้ลงทุนแมน) */
function recordDeposit(thb) {
    if (!thb) return;
    deposits.push({ id: Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 5), at: Date.now(), thb: Math.round(thb * 100) / 100 });
    saveDeposits();
}
/* ยกเลิกรายการเติม (ใส่ผิด/ทดลอง) → ลงทุนแมนลบรายการนั้นตอน sync · เก็บเป็นรายการ "ยกเลิก" เพื่อไม่ให้เครื่องอื่นดึงกลับมา */
function cancelDeposit(id) {
    if (!deposits.some(d => d.id === id) || deposits.some(d => d.cancel === id)) return;
    const dep = liveDeposits().find(d => d.id === id);
    deposits.push({ id: 'c' + id, at: Date.now(), thb: 0, cancel: id });
    saveDeposits();
    // เอาเงินที่เติมผิดออกจากเงินสดด้วย: หักบาทก่อน ที่แลกเป็นดอลลาร์ไปแล้วหักจากดอลลาร์ตามเรตตอนนี้
    if (dep && dep.thb > 0) {
        const thbCash = myPortfolio.find(isThbCash) || (IS_FUND_PF ? myPortfolio.find(isCashAsset) : null);
        let left = dep.thb;
        if (thbCash) { const take = Math.min(left, thbCash.shares || 0); thbCash.shares = Math.round(((thbCash.shares || 0) - take) * 100) / 100; left -= take; }
        const usd = !IS_FUND_PF ? cashAssetUsd(false) : null, rate = fxRateNow();
        if (left > 0.004 && usd && rate > 0) { const takeUsd = Math.min(left / rate, usd.shares || 0); usd.shares = Math.round(((usd.shares || 0) - takeUsd) * 100) / 100; }
        syncAssetValues();
        renderAndCalculate();
    }
    persistPortfolio();
    flushCloudSave();
    if (assetSheetIndex != null) refreshAssetSheet();
    showToast('ยกเลิกรายการแล้ว · ลงทุนแมนจะลบให้ตอน sync');
}
/* รายการเติมที่ยังนับอยู่ (หักถอน/ยกเลิกแล้ว) · สูตรเดียวกับ src/lib/portfolio-summary.ts › effectiveDeposits */
function liveDeposits() {
    const cancelled = new Set(deposits.filter(d => d.cancel).map(d => d.cancel));
    const stack = [];
    for (const d of [...deposits].filter(x => !x.cancel && x.thb && !cancelled.has(x.id)).sort((a, b) => a.at - b.at)) {
        if (d.thb > 0) { stack.push({ ...d }); continue; }
        let w = -d.thb;
        while (w > 0.004 && stack.length) {
            const last = stack[stack.length - 1];
            if (last.thb <= w + 0.004) { w -= last.thb; stack.pop(); } else { last.thb = Math.round((last.thb - w) * 100) / 100; w = 0; }
        }
    }
    return stack;
}
function mergeDeposits(list) {
    if (!Array.isArray(list)) return;
    const have = new Set(deposits.map(d => d.id));
    let added = false;
    for (const d of list) if (d && d.id && !have.has(d.id) && (d.thb || d.cancel)) { deposits.push(d); added = true; }
    if (added) { deposits.sort((a, b) => a.at - b.at); saveDeposits(); }
}
let pendingPortfolioRepairSync = false;

/** @type {Asset[]} */
let myPortfolio = (() => {
    // ข้อมูลเสีย (JSON พัง/ไม่มีชื่อ/ตัวเลขเพี้ยน) → ทิ้งเฉพาะรายการที่เสีย ไม่ให้ทั้งหน้าล่ม
    let raw = null;
    try { raw = JSON.parse(store.getItem('myPortfolio')); } catch { raw = null; }
    if (!Array.isArray(raw)) return defaultAssets;
    const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
    return raw.filter(a => a && typeof a.name === 'string' && a.name.trim())
        .map(a => ({ ...a, name: a.name.trim(), shares: num(a.shares), avgCost: num(a.avgCost), target: num(a.target) }));
})();
pendingPortfolioRepairSync = isPortfolioBroken(myPortfolio);
myPortfolio = mergeDefaultPortfolio(myPortfolio);
myPortfolio = applyStrategyMigration(myPortfolio);
myPortfolio = myPortfolio.map(a => {
    const group = a.group || inferGroup(a.name, a.kind);
    const kind = a.kind || inferKind(a.name, group);
    /** @type {Asset} */
    const item = {
        name: a.name,
        kind,
        group: isCashGroup(group) ? group : group,
        shares: a.shares ?? 0,
        avgCost: kind === 'cash' ? 1 : (a.avgCost ?? 0),
        target: a.target ?? 0,
        peakValue: a.peakValue || 0,
        tiersDone: a.tiersDone || [false, false, false],
        ...(a.navManual ? { navManual: a.navManual } : {})
    };
    if ((!item.shares || item.shares === 0) && a.value > 0) item._legacyValue = a.value;
    if ((!item.avgCost || item.avgCost === 0) && a.cost > 0 && item.shares > 0) {
        item.avgCost = a.cost / item.shares;
    }
    return item;
});
myPortfolio = repairPortfolioList(myPortfolio);
sortPortfolioByGroup();

function getPrice(symbol) {
    return priceCache[symbol]?.price || 0;
}

/* เงินสดบาทในพอร์ตดอลลาร์ */
/** @param {Asset} a */
function isThbCash(a) { return !IS_FUND_PF && isCashAsset(a) && String(a.name).toUpperCase() === 'THB'; }
/* เรต ฿/USD ตอนนี้ (ถ้ายังโหลดไม่เสร็จ ใช้ค่าที่จำไว้) */
function fxRateNow() {
    if (usdThbRate > 0) return usdThbRate;
    try { const m = Number(localStorage.getItem('fxMid:v1')); if (m > 0) return m * (1 - FX_SPREAD[fxMode()]); } catch { /* ignore */ }
    return 0;
}
/* พอร์ตผสม: แต่ละตัวมีสกุลของตัวเอง — กองทุนไทย / หุ้นไทย (.BK) = บาท · หุ้น US = ดอลลาร์
 * ราคา/ทุนต่อหน่วย เก็บและแสดงเป็นสกุลของตัวนั้น · มูลค่า/ต้นทุนรวม แปลงเป็นสกุลของพอร์ตตามเรต */
function priceKind(name) {
    const s = String(name || '').toUpperCase(), c = priceCache[name] || priceCache[s];
    if (c?.navDate) return 'fund';
    if (/\.BK$/.test(s)) return 'th';
    if (!US_TICKER.test(s)) return 'fund';
    if (c && (c.analysisAt || c.marketState)) return 'us';
    return IS_FUND_PF ? 'fund' : 'us';
}
const isFundAsset = a => !isCashAsset(a) && priceKind(a.name) === 'fund';
/** @param {Asset} a */
function aCur(a) {
    if (isCashAsset(a)) return isThbCash(a) ? 'THB' : PF_CUR;
    return priceKind(a.name) === 'us' ? 'USD' : 'THB';
}
/* ตัวคูณ สกุลของสินทรัพย์ → สกุลของพอร์ต (เรตยังไม่มา = 0) */
/** @param {Asset} a */
function aFx(a) {
    const c = aCur(a);
    if (c === PF_CUR) return 1;
    const r = fxRateNow();
    if (!(r > 0)) return 0;
    return PF_CUR === 'USD' ? 1 / r : r;
}
const aSign = a => (aCur(a) === 'THB' ? '฿' : '$');
const aUnit = a => (isFundAsset(a) ? 'หน่วย' : 'หุ้น');
const aDec = a => (isFundAsset(a) ? 4 : 2);
function fmtPx(n, a) { return aSign(a) + fmt(n, aDec(a)); }
/** @param {Asset} a @param {number} [n] */
function cashAmt(a, n = a.shares || 0) { return isThbCash(a) ? '฿' + fmt(n, 2) : fmtTrade(n); }

function syncAssetValues() {
    myPortfolio.forEach(a => {
        if (isCashAsset(a)) {
            // เงินสดบาทในพอร์ต USD: จำนวนเป็นบาท · มูลค่าเป็น USD ตามเรต
            const px = isThbCash(a) ? (fxRateNow() > 0 ? 1 / fxRateNow() : 0) : 1;
            a.price = px;
            a.avgCost = px;
            a.value = (a.shares || 0) * px;
            a.cost = a.value;
            return;
        }
        const price = getPrice(a.name);
        if (a._legacyValue && price > 0) {
            a.shares = a._legacyValue / price;
            delete a._legacyValue;
        }
        a.price = price;
        const fx = aFx(a);
        a.value = (a.shares || 0) * price * fx;
        a.cost = (a.shares || 0) * (a.avgCost || 0) * fx;
    });
}
