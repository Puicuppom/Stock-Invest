/* ⚠️ ไฟล์นี้สร้างอัตโนมัติจาก rebalance-src/*.js — อย่าแก้ตรงนี้ (จะถูกเขียนทับ)
 * แก้ที่ rebalance-src/ แล้วรัน npm run build:rebalance */
//#region 00-types.js
// @ts-check
/* ตรวจชนิดข้อมูลด้วย TypeScript (ไม่ต้องคอมไพล์ · เบราว์เซอร์รันไฟล์นี้ตรง ๆ เหมือนเดิม)
 * คำสั่ง: npm run typecheck:rebalance · รันอัตโนมัติก่อน build ทุกครั้ง */
/** @typedef {'stock' | 'etf' | 'fund' | 'cash' | string} AssetKind */
/**
 * @typedef {object} Asset  สินทรัพย์ 1 แถวในพอร์ต (เก็บใน localStorage/คลาวด์)
 * @property {string} name        ตัวย่อหุ้น / รหัสกองทุน / USD / THB
 * @property {AssetKind} [kind]
 * @property {string} [group]     กลุ่มเป้าหมาย (income / growth / cash …)
 * @property {number} shares      จำนวนหุ้น/หน่วย (เงินสด = จำนวนเงิน)
 * @property {number} avgCost     ทุนเฉลี่ยต่อหน่วย · สกุลของตัวนั้น (กองทุน/หุ้นไทย = บาท)
 * @property {number} target      เป้า % ของพอร์ต
 * @property {number} [price]     ราคาล่าสุด · สกุลของตัวนั้น (คำนวณ ไม่ได้เก็บ)
 * @property {number} [value]     มูลค่า · สกุลของพอร์ต (คำนวณ)
 * @property {number} [cost]      ต้นทุนรวม · สกุลของพอร์ต (คำนวณ)
 * @property {number} [peakValue]
 * @property {boolean[]} [tiersDone]
 * @property {string} [role]
 * @property {number} [_legacyValue] ข้อมูลรุ่นเก่าที่เก็บเป็นมูลค่า → แปลงเป็นจำนวนหุ้นเมื่อได้ราคา
 * @property {boolean} [_combo]      แถวเงินสดรวม (USD+THB) ที่สร้างตอนแสดงผล
 * @property {Asset[]} [_parts]
 */
/**
 * @typedef {object} PriceEntry  ราคาที่จำไว้ (priceCache:v1) ต่อ 1 ตัว
 * @property {number} price
 * @property {number} [at]
 * @property {boolean} [error]
 * @property {string} [navDate]   มี = กองทุนไทย (NAV)
 * @property {number} [analysisAt] มี = เคยได้ข้อมูลแบบหุ้น
 * @property {string} [marketState]
 * @property {number} [changePercent]
 * @property {{ price: number, changePercent?: number, session?: string } | null} [ext]  ราคาก่อนเปิด/หลังปิด
 * @property {{ analystTarget?: number } & Record<string, any>} [fairValue]  เป้านักวิเคราะห์ ฯลฯ
 */
//#endregion 00-types.js

//#region 01-config.js
/* หน้าปรับพอร์ต · ค่าตั้ง · รายชื่อพอร์ต · สกุลพอร์ต · กลุ่ม/แผน · สินทรัพย์ตั้งต้น
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */
const SUPABASE_URL = window.REBALANCE_CONFIG?.SUPABASE_URL || '';
const SUPABASE_ANON_KEY = window.REBALANCE_CONFIG?.SUPABASE_ANON_KEY || '';
const SYNC_KEY = window.REBALANCE_CONFIG?.SYNC_KEY || '';

/* ── หลายพอร์ต ──
 * พอร์ตหลัก (id "main") ใช้คีย์ localStorage และ sync_key เดิมทุกอย่าง ข้อมูลเก่าจึงไม่ต้องย้าย
 * พอร์ตอื่นเก็บคีย์แบบ "pf:<id>:<key>" และซิงค์เป็นแถวของตัวเอง "<SYNC_KEY>__pf_<id>"
 * รายชื่อพอร์ตซิงค์ในแถว "<SYNC_KEY>__portfolios" */
/* ตัดคำขอที่ค้างเกินเวลา (เน็ตมือถือหลุด/เซิร์ฟเวอร์ช้า) · เบราว์เซอร์เก่าที่ไม่มี AbortSignal.timeout → ไม่ตัด */
function tdTimeout(ms) { try { return AbortSignal.timeout(ms); } catch { return undefined; } }
const PF_MAIN_ID = 'main';
const PF_INDEX_KEY = 'rbPortfolioIndex';
const PF_ACTIVE_KEY = 'rbActivePortfolio';
const PF_INDEX_SYNC_KEY = SYNC_KEY ? SYNC_KEY + '__portfolios' : '';

function pfStorageKey(id, key) {
    return id === PF_MAIN_ID ? key : `pf:${id}:${key}`;
}

function pfSyncKey(id) {
    if (!SYNC_KEY) return '';
    return id === PF_MAIN_ID ? SYNC_KEY : `${SYNC_KEY}__pf_${id}`;
}

function normalizePortfolioIndex(raw) {
    const list = Array.isArray(raw?.list) ? raw.list : [];
    const seen = new Set();
    const clean = [];
    for (const p of list) {
        const id = String(p?.id || '').replace(/[^a-z0-9]/gi, '');
        if (!id || seen.has(id)) continue;
        seen.add(id);
        clean.push({ id, name: String(p.name || '').trim() || 'พอร์ต', ...(p.cur === 'THB' ? { cur: 'THB' } : {}) });
    }
    if (!seen.has(PF_MAIN_ID)) clean.unshift({ id: PF_MAIN_ID, name: 'พอร์ตหลัก' });
    const deleted = (Array.isArray(raw?.deleted) ? raw.deleted : [])
        .map(String).filter(id => id !== PF_MAIN_ID);
    return {
        list: clean.filter(p => !deleted.includes(p.id)),
        deleted,
        fx: raw?.fx === 'mid' ? 'mid' : 'dime',
        updatedAt: Number(raw?.updatedAt) || 0
    };
}

function loadPortfolioIndex() {
    try {
        return normalizePortfolioIndex(JSON.parse(localStorage.getItem(PF_INDEX_KEY) || 'null'));
    } catch {
        return normalizePortfolioIndex(null);
    }
}

let portfolioIndex = loadPortfolioIndex();

function savePortfolioIndexLocal() {
    localStorage.setItem(PF_INDEX_KEY, JSON.stringify(portfolioIndex));
}

const activePortfolioId = (() => {
    const saved = localStorage.getItem(PF_ACTIVE_KEY);
    return portfolioIndex.list.some(p => p.id === saved) ? saved : PF_MAIN_ID;
})();
const ACTIVE_SYNC_KEY = pfSyncKey(activePortfolioId);
/* พอร์ตกองทุนรวมไทย: ทุกค่าเก็บเป็นบาท ราคา = NAV ต่อหน่วย
 * เลือกประเภทอัตโนมัติจากของในพอร์ต: มีหุ้น US (ตัวย่ออังกฤษล้วน เช่น WDC, BRK.B) → พอร์ตหุ้น US · มีแต่กองทุนไทย → พอร์ตกองทุน */
// หุ้น: ตัวย่อ US (WDC, BRK.B, BRK-B) หรือหุ้นไทย (PTT.BK) · กองทุน: เคยได้ราคาเป็น NAV (มีวันที่ NAV) หรือรหัสแบบกองทุน (มีขีด/วงเล็บ/ยาวเกิน 5 ตัว)
const US_TICKER = /^[A-Z]{1,5}([.-][A-Z]{1,2})?$/;
/* mix = true → คืน 'MIX' เมื่อพอร์ตหุ้นมีกองทุนไทย/หุ้นไทยปน (ไว้แสดงป้าย) */
function detectPortfolioCur(id, fallback, mix = false) {
    let list = null, prices = {};
    try { list = JSON.parse(localStorage.getItem(pfStorageKey(id, 'myPortfolio')) || 'null'); } catch { /* ignore */ }
    try { prices = JSON.parse(localStorage.getItem('priceCache:v1') || '{}') || {}; } catch { /* ignore */ }
    const names = Array.isArray(list) ? list.filter(a => a && a.kind !== 'cash' && !['USD', 'THB'].includes(String(a.name).toUpperCase()) && (Number(a.shares) > 0 || Number(a.target) > 0)).map(a => String(a.name).toUpperCase()) : [];
    if (!names.length) return fallback;
    const isFund = n => !!prices[n]?.navDate;
    // พอร์ตกองทุน: รหัสคล้ายหุ้น US (เช่น KFGG) ยังถือเป็นกองทุน จนกว่าจะได้ราคาแบบหุ้นจริง → ไม่สลับประเภทไปมา
    const isStock = n => !isFund(n) && (/\.BK$/.test(n) || (US_TICKER.test(n) && (fallback !== 'THB' || !!prices[n]?.analysisAt || !!prices[n]?.marketState)));
    if (names.some(isStock)) return mix && names.some(n => !isStock(n) || /\.BK$/.test(n)) ? 'MIX' : 'USD';
    if (names.every(n => isFund(n) || !US_TICKER.test(n))) return 'THB';
    return fallback;
}
const PF_CUR = (() => {
    const entry = portfolioIndex.list.find(p => p.id === activePortfolioId);
    const saved = entry?.cur === 'THB' ? 'THB' : 'USD';
    const auto = detectPortfolioCur(activePortfolioId, saved);
    if (entry && auto !== saved) {   // ปรับประเภทที่บันทึกไว้ให้ตรงกับของในพอร์ต
        if (auto === 'THB') entry.cur = 'THB'; else delete entry.cur;
        portfolioIndex.updatedAt = Date.now();
        try { localStorage.setItem(PF_INDEX_KEY, JSON.stringify(portfolioIndex)); } catch { /* ignore */ }
        window.__pfTypeAutoFixed = true;
    }
    return auto;
})();
const IS_FUND_PF = PF_CUR === 'THB';
const CASH_NAME = IS_FUND_PF ? 'THB' : 'USD';
const CUR_SIGN = IS_FUND_PF ? '฿' : '$';
const UNIT = IS_FUND_PF ? 'หน่วย' : 'หุ้น';
if (IS_FUND_PF) document.documentElement.classList.add('fund-pf');

/* localStorage ที่แยกตามพอร์ตที่เปิดอยู่ */
const store = {
    getItem: key => localStorage.getItem(pfStorageKey(activePortfolioId, key)),
    setItem: (key, val) => localStorage.setItem(pfStorageKey(activePortfolioId, key), val),
    removeItem: key => localStorage.removeItem(pfStorageKey(activePortfolioId, key))
};

function getActivePortfolioName() {
    return portfolioIndex.list.find(p => p.id === activePortfolioId)?.name || 'พอร์ตหลัก';
}

/* กลุ่มอัตโนมัติ + สไตล์พอร์ต (สำเนาของ src/lib/portfolio-plan.ts) */
const PLAN_BUCKETS = {
    core: { icon: '📦', name: 'ETF', color: '#e2e8f0' },
    income: { icon: '💰', name: 'หุ้นปันผล', color: '#f0954a' },
    quality: { icon: '🚀', name: 'หุ้นเติบโต', color: '#22c55e' },
    dip: { icon: '🏷️', name: 'หุ้นลดราคา', color: '#ec4899' },
    small: { icon: '💎', name: 'หุ้นขนาดเล็ก', color: '#a78bfa' },
    cash: { icon: '💵', name: 'เงินสด', color: '#6f6585' }
};
const PLAN_PROFILE_DEFAULTS = {
    safe: { name: 'มั่นคง', mix: { core: 55, income: 25, quality: 10, cash: 10 } },
    balanced: { name: 'สมดุล', mix: { core: 40, income: 15, quality: 25, dip: 10, cash: 10 } },
    growth: { name: 'เติบโต', mix: { core: 30, quality: 35, dip: 20, small: 10, cash: 5 } }
};
/* สัดส่วนสไตล์ที่ผู้ใช้ตั้งเอง — เก็บใน localStorage กลาง (ใช้ร่วมกับหน้า คัดหุ้น › จัดพอร์ต) และซิงค์ไปกับพอร์ต */
const PLAN_STORE_KEY = 'planProfiles:v1';
function loadPlanProfiles() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(PLAN_STORE_KEY) || 'null'); } catch { /* ignore */ }
    const out = {};
    for (const [id, d] of Object.entries(PLAN_PROFILE_DEFAULTS)) {
        const m = saved?.profiles?.[id];
        out[id] = { name: d.name, mix: m && typeof m === 'object' ? { ...m } : { ...d.mix } };
    }
    return { profiles: out, updatedAt: Number(saved?.updatedAt) || 0 };
}
let planStore = loadPlanProfiles();
let PLAN_PROFILES = planStore.profiles;
function savePlanProfiles(touch = true) {
    if (touch) planStore.updatedAt = Date.now();
    planStore.profiles = PLAN_PROFILES;
    try { localStorage.setItem(PLAN_STORE_KEY, JSON.stringify({ profiles: Object.fromEntries(Object.entries(PLAN_PROFILES).map(([k, v]) => [k, v.mix])), updatedAt: planStore.updatedAt })); } catch { /* ignore */ }
}

/* แผนของพอร์ตนี้ — ต้องประกาศก่อน bootstrap() */
let myPlan = (() => { const v = localStorage.getItem(pfStorageKey(activePortfolioId, 'myPlan')); return PLAN_PROFILES[v] ? v : ''; })();
let planView = '';   // แท็บที่กำลังดูในการ์ด

const DEFAULT_PORTFOLIO_GROUPS = [
    { id: 'income', name: 'ปันผล', hint: 'Income · ปันผล Reinvest ซ่อมพอร์ต', kind: 'etf', profitTaking: false },
    { id: 'growth', name: 'เติบโต', hint: 'Tech Growth · เสาหลักหุ้นรายตัว', kind: 'stock', profitTaking: true },
    { id: 'alpha', name: 'Alpha', hint: 'Growth / Tactical · จับจังหวะตามแนวรับ', kind: 'stock', profitTaking: true },
    { id: 'cash', name: 'เงินสด', hint: 'Cash · สำรองและรอลงทุน', kind: 'cash', profitTaking: false }
];

function normalizePortfolioGroup(g) {
    const kind = g.kind || 'stock';
    const profitTaking = kind === 'cash' ? false : (g.profitTaking ?? (kind === 'stock'));
    return { ...g, kind, profitTaking };
}

function loadPortfolioGroups() {
    const saved = JSON.parse(store.getItem('portfolioGroups') || 'null');
    if (Array.isArray(saved) && saved.length) {
        return saved.map(normalizePortfolioGroup);
    }
    const legacy = JSON.parse(store.getItem('groupConfig') || 'null');
    return DEFAULT_PORTFOLIO_GROUPS.map(g => normalizePortfolioGroup({
        ...g,
        name: legacy?.labels?.[g.id] || g.name,
        hint: legacy?.hints?.[g.id] || g.hint
    }));
}

let portfolioGroups = loadPortfolioGroups();

function savePortfolioGroups() {
    store.setItem('portfolioGroups', JSON.stringify(portfolioGroups));
    scheduleCloudSave();
}

function groupIds() {
    return portfolioGroups.map(g => g.id);
}

function getGroupMeta(id) {
    return portfolioGroups.find(g => g.id === id);
}

function getGroupLabel(id) {
    return getGroupMeta(id)?.name || id;
}

function isCashGroup(id) {
    return getGroupMeta(id)?.kind === 'cash';
}

function groupUsesProfitTaking(groupId) {
    return false;
    if (isCashGroup(groupId)) return false;
    return getGroupMeta(groupId)?.profitTaking === true;
}

function getCashGroupId() {
    return portfolioGroups.find(g => g.kind === 'cash')?.id || 'cash';
}

const STRATEGY = {
    QQQI: { target: 38, group: 'income', kind: 'etf', role: 'แกนปันผลรายเดือน · Reinvest' },
    RDTE: { target: 7,  group: 'income', kind: 'etf', role: 'ปันผลรายสัปดาห์ · Yield สูง' },
    MSFT: { target: 20, group: 'growth', kind: 'stock', role: 'เสาหลัก Tech · ปรับฐานน้อย' },
    AVGO: { target: 15, group: 'growth', kind: 'stock', role: 'หุ้นเติบโตระยะยาว' },
    META: { target: 12, group: 'alpha',  kind: 'stock', role: 'FCF แข็ง · ซื้อตามส่วนลด' },
    PLTR: { target: 8,  group: 'alpha',  kind: 'stock', role: 'ซิ่งพื้นฐานดี · จับจังหวะ' }
};

const defaultAssets = [
    { name: 'QQQI', kind: 'etf',   group: 'income', shares: 0, avgCost: 0, target: 38 },
    { name: 'RDTE', kind: 'etf',   group: 'income', shares: 0, avgCost: 0, target: 7 },
    { name: 'MSFT', kind: 'stock', group: 'growth', shares: 0, avgCost: 0, target: 20 },
    { name: 'AVGO', kind: 'stock', group: 'growth', shares: 0, avgCost: 0, target: 15 },
    { name: 'META', kind: 'stock', group: 'alpha',  shares: 0, avgCost: 0, target: 12 },
    { name: 'PLTR', kind: 'stock', group: 'alpha',  shares: 0, avgCost: 0, target: 8 },
    { name: 'USD',  kind: 'cash',  group: 'cash',   shares: 0, avgCost: 1, target: 0 },
    // เงินสดบาท (เติมบาทเข้าโบรกก่อนแลกเป็นดอลลาร์) · มูลค่าคิดเป็น USD ตามเรตแลกเงิน
    { name: 'THB',  kind: 'cash',  group: 'cash',   shares: 0, avgCost: 1, target: 0 }
];

const ETF_SYMBOLS = new Set(['QQQI', 'RDTE', 'JEPQ', 'SMH', 'IBIT', 'VOO', 'SPY', 'QQQ', 'VTI', 'ACWI']);

const CASH_SYMBOLS = new Set(['USD', 'THB', 'CASH', 'เงินสด']);

function inferKind(name, group) {
    if (isCashGroup(group)) return 'cash';
    const metaKind = getGroupMeta(group)?.kind;
    if (metaKind === 'etf') return 'etf';
    if (metaKind === 'stock') {
        return ETF_SYMBOLS.has(String(name).toUpperCase()) ? 'etf' : 'stock';
    }
    return ETF_SYMBOLS.has(String(name).toUpperCase()) ? 'etf' : 'stock';
}

/** @param {Asset} asset */
function resolveAssetGroup(asset) {
    const g = asset.group || inferGroup(asset.name, asset.kind);
    if (isCashAsset(asset) && isCashGroup(g)) return g;
    if (isCashAsset(asset)) return getCashGroupId();
    return g;
}

function inferGroup(name, kind) {
    if (kind === 'cash') return getCashGroupId();
    const s = STRATEGY[name];
    if (s && getGroupMeta(s.group)) return s.group;
    if (kind === 'etf') {
        return portfolioGroups.find(g => g.kind === 'etf')?.id || portfolioGroups[0]?.id;
    }
    return portfolioGroups.find(g => g.kind === 'stock')?.id || portfolioGroups[0]?.id;
}

/** @param {Asset} asset */
function isCashAsset(asset) {
    if (asset.kind === 'cash') return true;
    return isCashGroup(getAssetGroup(asset));
}

function getAssetRole(name) {
    return STRATEGY[name]?.role || '';
}

function mergeDefaultPortfolio(list) {
    // หุ้นตั้งต้นใส่ให้เฉพาะพอร์ตหลัก · พอร์ตย่อยมีแค่ที่ผู้ใช้เพิ่มเอง (เงินสดเติมให้ใน fixCashNames)
    if (IS_FUND_PF || activePortfolioId !== PF_MAIN_ID) return list;
    const removed = new Set(deletedAssets.map(n => n.toUpperCase()));
    const names = new Set(list.map(a => a.name));
    defaultAssets.forEach(d => {
        if (!names.has(d.name) && !removed.has(d.name)) {
            // เงินสดต้องอยู่กลุ่มเงินสดของพอร์ตนี้ (id กลุ่มอาจไม่ใช่ 'cash')
            list.push({ ...d, ...(d.kind === 'cash' ? { group: getCashGroupId() } : {}), peakValue: 0, tiersDone: [false, false, false] });
        }
    });
    return list;
}

function markAssetDeleted(name) {
    const sym = String(name).toUpperCase();
    if (!deletedAssets.includes(sym)) {
        deletedAssets.push(sym);
        store.setItem('deletedAssets', JSON.stringify(deletedAssets));
    }
}

function unmarkAssetDeleted(name) {
    const sym = String(name).toUpperCase();
    deletedAssets = deletedAssets.filter(n => n !== sym);
    store.setItem('deletedAssets', JSON.stringify(deletedAssets));
}

function applyStrategyMigration(list) {
    if (store.getItem('strategyTargets') === '2') return list;
    list.forEach(a => {
        if (a.kind === 'cash' || a.group === 'cash' || isCashGroup(a.group)) {
            a.kind = 'cash';
            a.group = isCashGroup(a.group) ? a.group : getCashGroupId();
            a.avgCost = 1;
            return;
        }
        const s = STRATEGY[a.name];
        if (s) {
            a.target = s.target;
            a.group = s.group;
            a.kind = s.kind;
        } else if (!a.group) {
            a.group = inferGroup(a.name, a.kind || inferKind(a.name, a.group));
        }
    });
    store.setItem('strategyTargets', '2');
    return list;
}

function sortPortfolioByGroup() {
    myPortfolio.sort((a, b) => {
        const ga = groupIds().indexOf(getAssetGroup(a));
        const gb = groupIds().indexOf(getAssetGroup(b));
        return ga - gb;
    });
}
//#endregion 01-config.js

//#region 02-data.js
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
    const item = {
        name: a.name,
        kind,
        group: isCashGroup(group) ? group : group,
        shares: a.shares ?? 0,
        avgCost: kind === 'cash' ? 1 : (a.avgCost ?? 0),
        target: a.target ?? 0,
        peakValue: a.peakValue || 0,
        tiersDone: a.tiersDone || [false, false, false]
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
//#endregion 02-data.js

//#region 03-prices.js
/* หน้าปรับพอร์ต · ดึงราคา: หุ้น · NAV กองทุน · ราคาสด · หยุดโหลดตอนซ่อนหน้า
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */

/* ข้อมูลวิเคราะห์ (มูลค่ายุติธรรม/แนวรับ/กลุ่ม) ที่เพิ่งโหลดไม่เกิน 5 นาที ไม่ต้องโหลดซ้ำ
 * เช่น ตอนเปิดหน้าโหลดจากข้อมูลในเครื่องแล้ว → พอข้อมูลคลาวด์มาถึงจะโหลดเฉพาะตัวที่เพิ่มเข้ามา */
const ANALYSIS_FRESH_MS = 5 * 60 * 1000;
const analysisFresh = sym => {
    const c = priceCache[sym];
    // ข้อมูลรุ่นเก่า (ยังไม่มีแนวรับทุกระดับสำหรับแผนซื้อ) → ดึงใหม่
    return !!(c && !c.error && c.analysisAt && Array.isArray(c.supports) && 'stage' in c && Date.now() - c.analysisAt < ANALYSIS_FRESH_MS);
};

const fundTried = new Set();
async function fetchPrices(fullRender = false, force = false) {
    const fxPromise = fetchUsdThbRate();
    if (priceFetching) {
        // กำลังโหลดรอบก่อนอยู่ → นัดโหลดอีกรอบเมื่อเสร็จ (เช่น คลาวด์เพิ่มหุ้นเข้ามาระหว่างนั้น)
        priceRefetch = priceRefetch || fullRender || 'yes';
        await fxPromise;
        return { busy: true, total: 0, failed: 0 };
    }
    const symbols = myPortfolio.filter(a => !isCashAsset(a)).map(a => a.name).filter(Boolean);
    if (!symbols.length) {
        await fxPromise;
        return { total: 0, failed: 0 };
    }

    priceFetching = true;

    // พอร์ตผสมได้: กองทุนไทย → NAV · หุ้น US/ไทย → /api/stock
    const fundSyms = symbols.filter(sym => priceKind(sym) === 'fund');
    let stockSyms = symbols.filter(sym => priceKind(sym) !== 'fund');
    if (fundSyms.length) {
        await fetchFundNavs(fundSyms);
        // รหัสหน้าตาเหมือนหุ้น US แต่ไม่พบ NAV → ลองเป็นหุ้น
        const asStock = fundSyms.filter(sym => priceCache[sym]?.error && !priceCache[sym]?.navDate && US_TICKER.test(String(sym).toUpperCase()) && !fundTried.has('s:' + sym));
        asStock.forEach(sym => fundTried.add('s:' + sym));
        stockSyms = stockSyms.concat(asStock);
    }
    if (!stockSyms.length) {
        savePriceCache();
        priceFetching = false;
        await fxPromise;
        priceRefetch = false;
        syncAssetValues();
        if (fullRender || !document.querySelector('.asset-card')) renderAndCalculate(); else recalculate();
        return { total: symbols.length, failed: symbols.filter(sym => priceCache[sym]?.error).length };
    }

    await Promise.all(stockSyms.filter(sym => force || !analysisFresh(sym)).map(async (symbol) => {
        try {
            const res = await fetch(`/api/stock?symbol=${encodeURIComponent(symbol)}`, { signal: tdTimeout(25000) });
            const data = await res.json();
            if (res.ok && data.price) {
                priceCache[symbol] = {
                    price: data.price,
                    at: Date.now(),
                    analysisAt: Date.now(),
                    fairValue: data.fairValue || null,
                    srLevels: data.srLevels || null,
                    plan: data.plan || null,
                    // แผนซื้อ 3 ไม้: แนวรับทุกระดับ + ความผันผวนรายวัน
                    supports: Array.isArray(data.supports) ? data.supports : [],
                    atr: Number.isFinite(data.atr) ? data.atr : null,
                    // Stage 1–4 (สูตรเดียวกับหน้าวิเคราะห์หุ้น)
                    stage: data.stage || null,
                };
                rememberPlan(symbol, data.plan);
            } else {
                priceCache[symbol] = {
                    price: priceCache[symbol]?.price || 0,
                    fairValue: priceCache[symbol]?.fairValue || null,
                    srLevels: priceCache[symbol]?.srLevels || null,
                    plan: priceCache[symbol]?.plan || null,
                    error: true,
                };
            }
        } catch {
            priceCache[symbol] = {
                price: priceCache[symbol]?.price || 0,
                fairValue: priceCache[symbol]?.fairValue || null,
                srLevels: priceCache[symbol]?.srLevels || null,
                plan: priceCache[symbol]?.plan || null,
                error: true,
            };
        }
    }));

    // ไม่พบเป็นหุ้น (และไม่ใช่หุ้นไทย) → อาจเป็นกองทุนไทยที่รหัสคล้ายหุ้น US
    // (ลองครั้งเดียวต่อการเปิดหน้า กันยิงซ้ำทุกรอบ)
    const asFund = stockSyms.filter(sym => priceCache[sym]?.error && !priceCache[sym]?.analysisAt && !/\.BK$/i.test(sym) && !fundSyms.includes(sym) && !fundTried.has(sym));
    asFund.forEach(sym => fundTried.add(sym));
    if (asFund.length) await fetchFundNavs(asFund);

    priceFetching = false;
    // ราคาจากเส้นทางวิเคราะห์อาจแคชไว้ ~15 นาที → ทับด้วยราคาสดทันที
    await fetchLiveQuotes(false);
    savePriceCache();
    syncAssetValues();
    await fxPromise;

    if (fullRender || !document.querySelector('.asset-card')) {
        renderAndCalculate();
    } else {
        recalculate();
    }
    if (priceRefetch) {
        const full = priceRefetch === true;
        priceRefetch = false;
        // โหลดเฉพาะตัวที่ยังไม่มีข้อมูลวิเคราะห์ ไม่ต้องโหลดทั้งพอร์ตซ้ำ
        if (myPortfolio.some(x => !isCashAsset(x) && !isFundAsset(x) && !priceCache[x.name]?.srLevels && !priceCache[x.name]?.error)) setTimeout(() => fetchPrices(full), 0);
    }
    return { total: symbols.length, failed: symbols.filter(sym => priceCache[sym]?.error).length };
}

/* ── ราคาสด: ดึงทุกตัวในคำขอเดียว (ไม่แคช) ทุก 30 วิ ขณะเปิดหน้าอยู่ ── */
let liveFetching = false;
let lastLiveAt = 0;
/* NAV กองทุนรวม (บาท/หน่วย) — อัปเดตวันละครั้งหลังกองทุนประกาศ */
async function fetchFundNavs(codes) {
    try {
        const res = await fetch(`/api/fund?codes=${codes.map(encodeURIComponent).join(',')}`, { signal: tdTimeout(20000) });
        const { navs } = res.ok ? await res.json() : { navs: {} };
        for (const c of codes) {
            const n = navs?.[c];
            priceCache[c] = n && n.nav > 0
                ? { price: n.nav, at: Date.now(), navDate: n.date, changePercent: n.changePercent, fundName: n.name, fairValue: null, srLevels: null, plan: null }
                : { ...(priceCache[c] || {}), price: priceCache[c]?.price || 0, error: true };
        }
    } catch {
        for (const c of codes) priceCache[c] = { ...(priceCache[c] || {}), price: priceCache[c]?.price || 0, error: true };
    }
}

async function fetchLiveQuotes(render = true) {
    // ราคาสดเฉพาะหุ้น (กองทุนใช้ NAV วันละครั้ง)
    const symbols = [...new Set(myPortfolio.filter(a => !isCashAsset(a) && !isFundAsset(a)).map(a => a.name).filter(Boolean))];
    if (!symbols.length || liveFetching) return 0;
    liveFetching = true;
    let n = 0;
    try {
        const items = symbols.map(s => /\.BK$/i.test(s) ? `${encodeURIComponent(s)}:TH` : `${encodeURIComponent(s)}:US`).join(',');
        const res = await fetch(`/api/quotes?items=${items}`, { cache: 'no-store', signal: tdTimeout(12000) });   // ค้าง = ไม่ล็อกการดึงราคาถาวร
        if (!res.ok) { livePauseUntil = Date.now() + 30000; return 0; }
        const { quotes } = await res.json();
        // ราคาชุดเดียวทั้งเว็บ: ส่งให้ Watchlist / หน้าหุ้น / หุ้นเด่น ด้วย
        if (window.LivePrices && quotes) window.LivePrices.publish(quotes);
        for (const s of symbols) {
            const q = quotes?.[`${s}::${/\.BK$/i.test(s) ? 'TH' : 'US'}`];
            if (!q || !(q.price > 0)) continue;
            priceCache[s] = { ...(priceCache[s] || {}), price: q.price, ext: q.ext || null, changePercent: Number.isFinite(q.changePercent) ? q.changePercent : null, marketState: q.marketState || null, at: Date.now(), error: false };
            n++;
        }
        if (n) { lastLiveAt = Date.now(); savePriceCache(); }
    } catch {
        /* ใช้ราคาเดิม */
        livePauseUntil = Date.now() + 30000;
    } finally {
        liveFetching = false;
    }
    if (n && render) {
        syncAssetValues();
        if (!document.querySelector('.asset-card')) renderAndCalculate(); else recalculate();
        refreshAssetSheetPrices();
    }
    updatePriceStamp();
    return n;
}

/* รับราคาที่หน้าอื่นดึงมา (ราคาชุดเดียวทั้งเว็บ) → อัปเดตพอร์ตทันที ไม่ต้องรอรอบของตัวเอง */
function applySharedPrices(map, render) {
    if (!map) return 0;
    let n = 0;
    for (const a of myPortfolio) {
        if (isCashAsset(a) || !a.name || isFundAsset(a)) continue;
        const s = a.name, k = window.LivePrices.key(`${s}::${/\.BK$/i.test(s) ? 'TH' : 'US'}`), v = map[k];
        if (!v || !(v.price > 0)) continue;
        const cur = priceCache[s];
        if (cur && cur.at && cur.at >= v.at && cur.price === v.price) continue;
        if (cur && cur.at && cur.at > v.at) continue;
        priceCache[s] = { ...(cur || {}), price: v.price, ext: v.ext || null, changePercent: Number.isFinite(v.changePercent) ? v.changePercent : null, marketState: v.marketState || null, at: v.at, error: false };
        n++;
    }
    if (n) {
        lastLiveAt = Math.max(lastLiveAt || 0, Date.now());
        savePriceCache();
        if (render) {
            syncAssetValues();
            if (!document.querySelector('.asset-card')) renderAndCalculate(); else recalculate();
            refreshAssetSheetPrices();
        }
    }
    return n;
}
if (window.LivePrices) {
    applySharedPrices(window.LivePrices.all(), false);
    let sharedT = 0, pendingShared = {};
    window.LivePrices.subscribe(changed => {
        Object.assign(pendingShared, changed);
        clearTimeout(sharedT);
        sharedT = setTimeout(() => { const m = pendingShared; pendingShared = {}; applySharedPrices(m, true); }, 120);
    });
}

function updatePriceStamp() {
    const btn = document.getElementById('btn-refresh');
    if (btn && lastLiveAt) btn.title = `ราคา ณ ${new Date(lastLiveAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · อัปเดตเองทุก 5 วิ`;
}

/* ราคาในแผ่นซื้อ/ขาย: ไม่ทับค่าที่ผู้ใช้พิมพ์เอง */
function refreshAssetSheetPrices() {
    const input = document.getElementById('trade-price');
    if (!input || input.dataset.touched || assetSheetIndex == null) return;
    const a = myPortfolio[assetSheetIndex];
    const p = getPrice(a?.name);
    if (p > 0) input.value = formatInputVal(p, a ? aDec(a) : 2);
}

// หน้าหลักค้าง iframe นี้ไว้ข้ามแท็บ (RebalanceHost) → ตอนซ่อนไม่ต้องดึงราคา
var rbShown = true;
window.addEventListener('message', e => {
    if (e.origin !== location.origin || !e.data || typeof e.data.rbActive !== 'boolean') return;
    const was = rbShown;
    rbShown = e.data.rbActive;
    if (rbShown && !was) {
        syncPortfolioIndex();
        if (Date.now() - lastLiveAt > 15000) fetchLiveQuotes();
        renderTodayCard();
    }
});
const rbLive = () => document.visibilityState === 'visible' && rbShown;
// ราคาสดทุก 5 วิ ขณะเปิดหน้าอยู่ · ดึงไม่สำเร็จ (Yahoo จำกัดการดึง) → พัก 30 วิ
var livePauseUntil = 0;
setInterval(() => {
    if (rbLive() && Date.now() >= livePauseUntil) fetchLiveQuotes();
}, 5000);
// แนวรับ/ต้านและมูลค่ายุติธรรม เปลี่ยนช้า → ดึงเต็มทุก 10 นาที
setInterval(() => {
    if (rbLive()) fetchPrices(false, true);
}, 600000);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastLiveAt > 15000) fetchLiveQuotes();
});

let toastTimer = null;
function showToast(msg, kind = '') {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast'; }, kind === 'error' ? 6500 : 2600);
}

async function refreshAll() {
    const btn = document.getElementById('btn-refresh');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('spinning');
    try {
        // รอรอบที่กำลังโหลดอยู่ (เช่น ตอนเปิดหน้า) ให้จบก่อน แล้วค่อยดึงใหม่
        let tries = 0;
        while (priceFetching && tries++ < 50) await new Promise(r => setTimeout(r, 200));
        const [result] = await Promise.all([
            fetchPrices(true, true),
            sb ? loadFromCloud().catch(() => setSyncStatus('error')) : null
        ]);
        renderAndCalculate();
        const time = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
        if (!result || result.total === 0) {
            showToast('ยังไม่มีหุ้นในพอร์ตนี้ให้อัปเดตราคา');
        } else if (result.failed === result.total) {
            showToast('อัปเดตราคาไม่สำเร็จ ลองใหม่อีกครั้ง', 'error');
        } else if (result.failed) {
            showToast(`อัปเดตแล้ว ${result.total - result.failed}/${result.total} ตัว · ${time}`, 'warn');
        } else {
            showToast(`อัปเดตราคา ${result.total} ตัวแล้ว · ${time}`);
        }
    } finally {
        btn.disabled = false;
        btn.classList.remove('spinning');
    }
}

document.getElementById('btn-refresh').addEventListener('click', refreshAll);
//#endregion 03-prices.js

//#region 04-cloud.js
/* หน้าปรับพอร์ต · ซิงค์คลาวด์ (Supabase) · ซ่อมข้อมูลพอร์ต
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */

/* ── Supabase cloud sync ──
 * ล็อกอินที่หน้าหลัก (บัญชีเดียวกับลงทุนแมน) · เซสชันเก็บในคีย์มาตรฐานของ supabase-js โดเมนเดียวกัน
 * → client ตัวนี้ใช้เซสชันนั้นอัตโนมัติ (RLS ให้อ่าน/เขียนเฉพาะแถวของเจ้าของ) */
const sb = SUPABASE_URL && SUPABASE_ANON_KEY && SYNC_KEY
    ? window.supabase?.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;
/* แนบโทเคนล็อกอินให้คำขอ /api/ ของเว็บ (แจ้งเตือน ฯลฯ ตรวจสิทธิ์จากโทเคนนี้) */
(() => {
    if (!sb) return;
    const orig = window.fetch.bind(window);
    window.fetch = async (input, init) => {
        try {
            const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
            if (u.origin === location.origin && u.pathname.startsWith('/api/')) {
                const token = (await sb.auth.getSession()).data.session?.access_token;
                if (token) {
                    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
                    if (!headers.has('Authorization')) headers.set('Authorization', 'Bearer ' + token);
                    return orig(input, { ...init, headers });
                }
            }
        } catch { /* ไม่แนบ */ }
        return orig(input, init);
    };
})();
let cloudSaving = false;
let cloudSaveTimer = null;
let realtimeChannel = null;

function setSyncStatus(state) {
    const el = document.getElementById('btn-sync');
    const labels = {
        local: 'เก็บในเครื่อง',
        synced: 'ซิงค์คลาวด์แล้ว',
        syncing: 'กำลังซิงค์',
        error: 'ไม่สำเร็จ',
        '': 'อัตโนมัติ'
    };
    const titles = {
        local: 'บันทึกในเครื่องนี้ ยังไม่ได้ตั้งค่าซิงค์',
        synced: 'ซิงค์แล้วทุกอุปกรณ์',
        syncing: 'กำลังซิงค์',
        error: 'ซิงค์ไม่สำเร็จ จะลองใหม่เมื่อมีการแก้ไข',
        '': 'ซิงค์อัตโนมัติ'
    };
    if (el) {
        el.classList.remove('synced', 'syncing', 'error', 'local');
        if (state) el.classList.add(state);
        el.title = titles[state] || titles[''];
        const label = el.querySelector('em');
        if (label) label.textContent = labels[state] || labels[''];
    }
    const set = document.getElementById('set-sync');
    if (set) set.textContent = ({ local: 'บันทึกในเครื่องนี้', synced: 'ซิงค์แล้ว', syncing: 'กำลังซิงค์', error: 'ซิงค์ไม่สำเร็จ' })[state] || 'อัตโนมัติ';
}

function normalizePortfolioList(list, skipMigration = false) {
    const removed = new Set(deletedAssets.map(n => n.toUpperCase()));
    list = (list || []).filter(a => !removed.has(String(a.name).toUpperCase()));
    list = mergeDefaultPortfolio(list);
    if (!skipMigration) list = applyStrategyMigration(list);
    list = list.map(a => {
        const group = a.group || inferGroup(a.name, a.kind);
        const kind = a.kind || inferKind(a.name, group);
        return {
            name: a.name,
            kind,
            group: isCashGroup(group) ? group : group,
            shares: a.shares ?? 0,
            avgCost: kind === 'cash' ? 1 : (a.avgCost ?? 0),
            target: a.target ?? 0,
            peakValue: a.peakValue || 0,
            tiersDone: a.tiersDone || [false, false, false]
        };
    });
    return repairPortfolioList(list);
}

function repairPortfolioList(list) {
    const validIds = new Set(portfolioGroups.map(g => g.id));
    const fallback = portfolioGroups.find(g => g.kind === 'stock')
        || portfolioGroups.find(g => g.kind === 'etf')
        || portfolioGroups[0];
    const bySymbol = new Map();
    for (const a of (Array.isArray(list) ? list : []).filter(x => x && typeof x.name === 'string' && x.name.trim())) {   // ข้ามรายการเสีย (ไม่มีชื่อ)
        const key = String(a.name).toUpperCase();
        if (!bySymbol.has(key)) bySymbol.set(key, []);
        bySymbol.get(key).push(a);
    }
    const out = [];
    for (const assets of bySymbol.values()) {
        const pick = assets.length === 1
            ? assets[0]
            : (assets.find(a => validIds.has(a.group || inferGroup(a.name, a.kind))) || assets[0]);
        const group = pick.group || inferGroup(pick.name, pick.kind);
        if (validIds.has(group)) {
            out.push({ ...pick, group });
            continue;
        }
        const newGroup = fallback?.id || getCashGroupId();
        const kind = isCashGroup(newGroup) ? 'cash' : inferKind(pick.name, newGroup);
        out.push({
            ...pick,
            group: newGroup,
            kind,
            avgCost: kind === 'cash' ? 1 : (pick.avgCost || 0)
        });
    }
    return fixCashNames(out);
}

/* USD / THB = เงินสดเสมอ (กันหลุดไปเป็นหุ้นเพราะกลุ่มไม่ตรง) */
function fixCashNames(list) {
    const out = list.map(a => CASH_SYMBOLS.has(String(a.name).toUpperCase()) && a.kind !== 'cash'
        ? { ...a, kind: 'cash', group: getCashGroupId(), avgCost: 1 }
        : a);
    // พอร์ตหุ้น US: มีเงินสดครบทั้ง ฿ และ $ เสมอ (แสดงรวมเป็นแถวเดียว) · พอร์ตกองทุน: บาทอย่างเดียว
    if (!IS_FUND_PF) {
        for (const cur of ['USD', 'THB']) {
            if (!out.some(a => String(a.name).toUpperCase() === cur)) out.push({ name: cur, kind: 'cash', group: getCashGroupId(), shares: 0, avgCost: 1, target: 0 });
        }
    }
    return out;
}

function isPortfolioBroken(list) {
    if (!Array.isArray(list) || !list.length) return false;
    const validIds = new Set(portfolioGroups.map(g => g.id));
    const seen = new Set();
    for (const a of list) {
        const key = String(a.name).toUpperCase();
        if (seen.has(key)) return true;
        seen.add(key);
        const g = a.group || inferGroup(a.name, a.kind);
        if (!validIds.has(g)) return true;
    }
    return false;
}

function applyPortfolioRepair() {
    myPortfolio = repairPortfolioList(myPortfolio);
    sortPortfolioByGroup();
}

function applyCloudData(cloud) {
    if (!cloud) return;
    if (Array.isArray(cloud.portfolioGroups) && cloud.portfolioGroups.length) {
        portfolioGroups = cloud.portfolioGroups.map(normalizePortfolioGroup);
        store.setItem('portfolioGroups', JSON.stringify(portfolioGroups));
    } else if (cloud.groupConfig) {
        portfolioGroups.forEach(g => {
            if (cloud.groupConfig.labels?.[g.id]) g.name = cloud.groupConfig.labels[g.id];
            if (cloud.groupConfig.hints?.[g.id]) g.hint = cloud.groupConfig.hints[g.id];
        });
        store.setItem('portfolioGroups', JSON.stringify(portfolioGroups));
    }
    mergeDeposits(cloud.deposits);
    if (Array.isArray(cloud.deletedAssets)) {
        deletedAssets = cloud.deletedAssets.map(n => String(n).toUpperCase());
        store.setItem('deletedAssets', JSON.stringify(deletedAssets));
    }
    if (Array.isArray(cloud.portfolio)) {
        if (isPortfolioBroken(cloud.portfolio)) pendingPortfolioRepairSync = true;
        myPortfolio = normalizePortfolioList(cloud.portfolio, true);
        sortPortfolioByGroup();
        store.setItem('myPortfolio', JSON.stringify(myPortfolio));
    }
    if (Array.isArray(cloud.profitTiers) && cloud.profitTiers.length === 3) {
        profitTiers = cloud.profitTiers;
        store.setItem('profitTiers', JSON.stringify(profitTiers));
        renderTierSettings();
    }
    if (typeof cloud.dipBuyPct === 'number') {
        dipBuyPct = cloud.dipBuyPct;
        store.setItem('dipBuyPct', String(dipBuyPct));
    }
    if (portfolioGroups.some(g => g.id === cloud.activeTab)) {
        activeTab = cloud.activeTab;
        store.setItem('activeTab', activeTab);
        updateTabUI();
    }
    if (typeof cloud.myPlan === 'string' && (cloud.myPlan === '' || PLAN_PROFILES[cloud.myPlan])) {
        myPlan = cloud.myPlan;
        store.setItem('myPlan', cloud.myPlan);
    }
    if (cloud.planProfiles?.profiles && Number(cloud.planProfiles.updatedAt) > planStore.updatedAt) {
        for (const [id, mix] of Object.entries(cloud.planProfiles.profiles)) if (PLAN_PROFILES[id] && mix) PLAN_PROFILES[id].mix = { ...mix };
        planStore.updatedAt = Number(cloud.planProfiles.updatedAt);
        savePlanProfiles(false);
    }
    if (cloud.strategyTargets) {
        store.setItem('strategyTargets', cloud.strategyTargets);
    }
    store.setItem('localUpdatedAt', String(cloud.updatedAt || Date.now()));
}

function getCloudPayload() {
    return {
        version: 1,
        portfolio: myPortfolio.map(a => ({
            name: a.name,
            kind: a.kind || inferKind(a.name, a.group),
            group: resolveAssetGroup(a),
            shares: a.shares || 0,
            avgCost: a.avgCost || 0,
            target: a.target || 0,
            peakValue: a.peakValue || 0,
            tiersDone: a.tiersDone || [false, false, false]
        })),
        profitTiers,
        dipBuyPct,
        activeTab,
        strategyTargets: store.getItem('strategyTargets') || '2',
        portfolioGroups,
        deletedAssets,
        deposits,
        myPlan: store.getItem('myPlan') || '',
        planProfiles: { profiles: Object.fromEntries(Object.entries(PLAN_PROFILES).map(([k, v]) => [k, v.mix])), updatedAt: planStore.updatedAt },
        updatedAt: Date.now()
    };
}

function scheduleCloudSave() {
    clearTimeout(cloudSaveTimer);
    cloudSaveTimer = setTimeout(saveToCloud, 900);
}

function flushCloudSave() {
    clearTimeout(cloudSaveTimer);
    return saveToCloud();
}

async function saveToCloud() {
    if (!sb) { setSyncStatus(SUPABASE_URL ? 'error' : 'local'); return; }
    if (cloudSaving) return;
    cloudSaving = true;
    const syncDelay = setTimeout(() => setSyncStatus('syncing'), 600);
    const payload = getCloudPayload();
    const { error } = await sb.from('portfolios').upsert({
        sync_key: ACTIVE_SYNC_KEY,
        data: payload,
        updated_at: new Date().toISOString()
    }, { onConflict: 'sync_key' });
    clearTimeout(syncDelay);
    cloudSaving = false;
    if (error) {
        console.warn('cloud save', error);
        setSyncStatus('error');
    } else {
        store.setItem('localUpdatedAt', String(payload.updatedAt));
        setSyncStatus('synced');
    }
}

async function loadFromCloud() {
    setSyncStatus('syncing');
    const { data, error } = await sb
        .from('portfolios')
        .select('data, updated_at')
        .eq('sync_key', ACTIVE_SYNC_KEY)
        .maybeSingle();

    if (error) {
        console.warn('cloud load', error);
        setSyncStatus('error');
        return;
    }

    const localUpdated = parseInt(store.getItem('localUpdatedAt') || '0', 10);
    if (!data) {
        await saveToCloud();
        return;
    }

    const cloudUpdated = new Date(data.updated_at).getTime();
    const cloud = data.data || {};
    const cloudPayloadUpdated = cloud.updatedAt || 0;

    if (cloudUpdated > localUpdated || cloudPayloadUpdated > localUpdated) {
        applyCloudData(cloud);
        setSyncStatus('synced');
    } else if (localUpdated > cloudUpdated) {
        await saveToCloud();
    } else {
        setSyncStatus('synced');
    }
}

function setupRealtime() {
    if (realtimeChannel) {
        sb.removeChannel(realtimeChannel);
        realtimeChannel = null;
    }
    realtimeChannel = sb
        .channel('portfolio-sync-' + activePortfolioId)
        .on('postgres_changes', {
            event: 'UPDATE',
            schema: 'public',
            table: 'portfolios',
            filter: 'sync_key=eq.' + ACTIVE_SYNC_KEY
        }, payload => {
            if (!payload.new?.data) return;
            const cloud = payload.new.data;
            const incomingAt = cloud.updatedAt || 0;
            const localUpdated = parseInt(store.getItem('localUpdatedAt') || '0', 10);
            if (incomingAt <= localUpdated) return;
            if (isUserEditing()) return;
            applyCloudData(cloud);
            if (document.querySelector('.asset-card')) {
                syncAssetValues();
                recalculate();
            } else {
                renderAndCalculate();
            }
            setSyncStatus('synced');
        })
        .subscribe();
}

async function initCloudSync() {
    if (!sb) { setSyncStatus(SUPABASE_URL ? 'error' : 'local'); return; }
    try {
        await loadFromCloud();
        setupRealtime();
    } catch { setSyncStatus('error'); }
}
//#endregion 04-cloud.js

//#region 05-fx-settings.js
/* หน้าปรับพอร์ต · เรตแลกเงิน · สกุลที่แสดง · แท็บ · ตั้งค่ากลุ่ม/ขั้นทำกำไร
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */

let usdThbRate = 0;
let usdThbMid = 0;
/* เรตแลกเงิน: 'dime' = อัตรากลางหักส่วนต่าง (ใกล้กับเรตขายดอลลาร์ใน Dime) · 'mid' = อัตรากลางตลาด
 * ใช้ร่วมทุกพอร์ต + ซิงค์ในรายชื่อพอร์ต (หน้าอื่น/ลงทุนแมนใช้ค่าเดียวกัน) */
const FX_SPREAD = { dime: 0.0018, mid: 0 };
function fxMode() { return portfolioIndex.fx === 'mid' ? 'mid' : 'dime'; }
function applyFxMode() {
    if (usdThbMid > 0) usdThbRate = usdThbMid * (1 - FX_SPREAD[fxMode()]);
}
async function setFxMode(mode) {
    portfolioIndex.fx = mode === 'mid' ? 'mid' : 'dime';
    portfolioIndex.updatedAt = Date.now();
    savePortfolioIndexLocal();
    applyFxMode();
    renderFxRate();
    updateFxModeButtons();
    renderAndCalculate();
    await savePortfolioIndexToCloud();
}
function updateFxModeButtons() {
    document.querySelectorAll('.fx-seg button').forEach(b => {
        const on = b.dataset.fx === fxMode();
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
    });
}
/* อัตราแลกเปลี่ยนบนกล่องสรุป: 1 $ = xx.xx ฿ */
function renderFxRate() {
    const el = document.getElementById('fx-rate');
    if (!el || !(usdThbRate > 0)) return;
    el.hidden = false;
    el.innerHTML = `<b>${usdThbRate.toFixed(2)}</b> ฿/USD`;
    el.title = `${fxMode() === 'dime' ? `เรตแบบ Dime (อัตรากลาง ${usdThbMid.toFixed(2)} − 0.18%)` : 'อัตรากลางตลาด USD/THB'} · อัปเดต ${new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}`;
}
let displayCurrency = (() => {
    try {
        if (IS_FUND_PF) return localStorage.getItem('rbCurrencyFund') === 'USD' ? 'USD' : 'THB';
        return localStorage.getItem('rbCurrency') === 'THB' ? 'THB' : 'USD';
    } catch { return IS_FUND_PF ? 'THB' : 'USD'; }
})();

function updateCurrencyButton() {
    const thb = displayCurrency === 'THB';
    document.querySelectorAll('.cur-seg:not(.fx-seg) button').forEach(b => {
        const on = b.dataset.cur === (thb ? 'THB' : 'USD');
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
    });
}

function setCurrency(cur) {
    if ((displayCurrency === 'THB') !== (cur === 'THB')) toggleCurrency();
}

function toggleCurrency() {
    displayCurrency = displayCurrency === 'THB' ? 'USD' : 'THB';
    try { localStorage.setItem(IS_FUND_PF ? 'rbCurrencyFund' : 'rbCurrency', displayCurrency); } catch { /* ignore */ }
    updateCurrencyButton();
    if (displayCurrency !== PF_CUR && !(usdThbRate > 0)) {
        showToast('กำลังโหลดค่าเงินบาท…');
        fetchUsdThbRate();
    }
    renderAndCalculate();
    if (typeof refreshAssetSheet === 'function' && assetSheetIndex != null) refreshAssetSheet();
}

let fxJob = null, fxAt = 0;
function fetchUsdThbRate() {
    // ใช้ร่วมกันระหว่างที่กำลังโหลด และไม่ดึงซ้ำภายใน 5 นาที
    if (fxJob) return fxJob;
    if (Date.now() - fxAt < 300000 && usdThbRate > 0) return Promise.resolve();
    fxJob = loadUsdThbRate().finally(() => { fxJob = null; fxAt = Date.now(); });
    return fxJob;
}
async function loadUsdThbRate() {
    try {
        const res = await fetch('/api/stock?symbol=THB%3DX', { signal: tdTimeout(15000) });
        const data = await res.json();
        if (res.ok && data.price > 0) {
            usdThbMid = data.price;
            try { localStorage.setItem('fxMid:v1', String(data.price)); } catch { /* ignore */ }
            applyFxMode();
            renderFxRate();
            if (document.querySelector('.asset-card')) {
                recalculate();
            } else {
                const { totalValue, totalTarget } = computePortfolio();
                updateSummary(totalValue, totalTarget);
            }
        }
    } catch { /* keep last rate */ }
}

function loadActiveTab() {
    const saved = store.getItem('activeTab');
    if (portfolioGroups.some(g => g.id === saved)) return saved;
    return portfolioGroups[0]?.id || 'income';
}

let activeTab = loadActiveTab();

function showProfitTaking() {
    return groupUsesProfitTaking(activeTab);
}

function updateProfitGroupsMeta() {
    const el = document.getElementById('profit-groups-meta');
    if (!el) return;
    const names = portfolioGroups.filter(g => groupUsesProfitTaking(g.id)).map(g => getGroupLabel(g.id));
    el.textContent = names.length ? names.join(', ') : 'ยังไม่ได้เลือกกลุ่ม';
}

function setTab(tab) {
    if (!portfolioGroups.some(g => g.id === tab)) return;
    activeTab = tab;
    store.setItem('activeTab', activeTab);
    updateTabUI();
    renderAndCalculate();
    scheduleCloudSave();
}

function rebuildTabBar() {
    const bar = document.getElementById('mode-bar');
    if (!bar) return;
    bar.innerHTML = portfolioGroups.map(g => {
        const pct = getTargetByGroup(g.id);
        const active = g.id === activeTab ? ' active' : '';
        return `<button class="mode-btn${active}" id="mode-${g.id}" type="button" onclick="setTab('${g.id}')">${getGroupLabel(g.id)} ${fmtPct(pct)}</button>`;
    }).join('');
}

function updateTabUI() {
    rebuildTabBar();
    const squadNote = document.getElementById('squad-note');
    if (squadNote) squadNote.textContent = '';
    updateGroupTargetSum();
    const addInput = document.getElementById('new-asset-name');
    if (addInput) {
        addInput.placeholder = IS_FUND_PF ? 'รหัสกองทุน เช่น K-USA-A(A) · เงินสดพิมพ์ THB' : 'ชื่อย่อ เช่น MSFT หรือรหัสกองทุน · เงินสดพิมพ์ USD';
    }
}

function renderGroupAllocationSettings() {
    const el = document.getElementById('group-allocation-rows');
    if (!el) return;
    const canDelete = portfolioGroups.length > 1;
    el.innerHTML = `<div class="group-allocation-cols">
            <span class="group-col-head col-drag" aria-hidden="true">≡</span>
            <span class="group-col-head col-name">ชื่อกลุ่ม</span>
            <span class="group-col-head">ประเภท</span>
            <span class="group-col-head" title="เปิดขายทำกำไร 3 ส่วน">กำไร</span>
            <span class="group-col-head">%</span>
            <span class="group-col-head col-del" aria-hidden="true"></span>
        </div>
        <div class="group-allocation-list" id="group-allocation-list">` + portfolioGroups.map(g => {
        const val = getTargetByGroup(g.id);
        const del = canDelete
            ? `<button type="button" class="btn-delete-group" aria-label="ลบกลุ่ม" onclick="deletePortfolioGroup('${g.id}')">✕</button>`
            : '';
        const profitCtrl = isCashGroup(g.id)
            ? `<span class="group-profit-off" title="เงินสด — ไม่ใช้ขายทำกำไร">—</span>`
            : `<label class="group-profit-toggle toggle-switch" title="เปิดขายทำกำไร 3 ส่วน">
                <input type="checkbox"${g.profitTaking ? ' checked' : ''} onchange="updateGroupProfitTaking('${g.id}', this.checked)">
                <span class="toggle-slider"></span>
               </label>`;
        const kindSelect = `<select class="group-kind-select" onchange="updateGroupKind('${g.id}', this.value)" aria-label="ประเภทกลุ่ม" title="ประเภทกลุ่ม">
            <option value="stock"${g.kind === 'stock' ? ' selected' : ''}>หุ้น</option>
            <option value="etf"${g.kind === 'etf' ? ' selected' : ''}>ETF</option>
            <option value="cash"${g.kind === 'cash' ? ' selected' : ''}>สด</option>
        </select>`;
        return `<div class="group-allocation-row" data-group-id="${g.id}">
            <button type="button" class="group-drag-handle" aria-label="สลับลำดับ ${getGroupLabel(g.id)}">≡</button>
            <input class="group-name-input" type="text" value="${getGroupLabel(g.id)}"
                oninput="updateGroupName('${g.id}', this.value)">
            ${kindSelect}
            ${profitCtrl}
            <div class="group-pct-cell">
                <input class="group-pct-input" type="text" inputmode="decimal" value="${formatInputVal(val)}"
                    oninput="updateGroupTarget('${g.id}', this.value)">
                <span class="group-pct-suffix">%</span>
            </div>
            ${del}
        </div>`;
    }).join('') + '</div>';
    updateGroupTargetSum();
    updateProfitGroupsMeta();
}

function updateGroupProfitTaking(id, enabled) {
    const g = getGroupMeta(id);
    if (!g || isCashGroup(id)) return;
    g.profitTaking = enabled;
    savePortfolioGroups();
    updateProfitGroupsMeta();
    if (activeTab === id) scheduleRecalculate();
}

function updateGroupKind(id, kind) {
    const g = getGroupMeta(id);
    if (!g || !['stock', 'etf', 'cash'].includes(kind)) return;
    const wasCash = g.kind === 'cash';
    g.kind = kind;
    if (kind === 'cash') g.profitTaking = false;
    myPortfolio.filter(a => getAssetGroup(a) === id).forEach(a => {
        if (kind === 'cash') {
            a.kind = 'cash';
            a.avgCost = 1;
        } else if (wasCash || a.kind === 'cash') {
            a.kind = inferKind(a.name, id);
            if (a.avgCost === 1) a.avgCost = 0;
        } else {
            a.kind = inferKind(a.name, id);
        }
    });
    savePortfolioGroups();
    persistPortfolio();
    renderGroupAllocationSettings();
    rebuildTabBar();
    updateTabUI();
    renderAndCalculate();
    scheduleCloudSave();
}

function updateGroupName(id, val) {
    const g = getGroupMeta(id);
    if (!g) return;
    g.name = val;
    savePortfolioGroups();
    rebuildTabBar();
    const breakdownEl = document.getElementById('target-breakdown');
    if (breakdownEl) {
        breakdownEl.textContent = portfolioGroups
            .map(gr => `${getGroupLabel(gr.id)} ${fmtPct(getTargetByGroup(gr.id))}`)
            .join(' · ');
    }
}

function addPortfolioGroup() {
    const id = 'g' + Date.now().toString(36);
    portfolioGroups.push(normalizePortfolioGroup({ id, name: 'กลุ่มใหม่', hint: '', kind: 'stock', targetPct: 0, profitTaking: false }));
    savePortfolioGroups();
    renderGroupAllocationSettings();
    rebuildTabBar();
    scheduleCloudSave();
}

function deletePortfolioGroup(id) {
    if (portfolioGroups.length <= 1) return;
    const meta = getGroupMeta(id);
    const assets = myPortfolio.filter(a => getAssetGroup(a) === id);
    if (assets.length) {
        const fallback = portfolioGroups.find(g => g.id !== id);
        if (!confirm(`กลุ่ม "${meta?.name || id}" มี ${assets.length} รายการ — ย้ายไป "${fallback.name}"?`)) return;
        assets.forEach(a => {
            a.group = fallback.id;
            if (isCashGroup(id) && !isCashGroup(fallback.id)) {
                a.kind = inferKind(a.name, fallback.id);
                if (a.avgCost === 1) a.avgCost = 0;
            } else if (!isCashGroup(id) && isCashGroup(fallback.id)) {
                a.kind = 'cash';
                a.avgCost = 1;
            }
        });
    }
    portfolioGroups = portfolioGroups.filter(g => g.id !== id);
    if (activeTab === id) {
        activeTab = portfolioGroups[0].id;
        store.setItem('activeTab', activeTab);
    }
    savePortfolioGroups();
    persistPortfolio();
    renderGroupAllocationSettings();
    rebuildTabBar();
    renderAndCalculate();
    scheduleCloudSave();
}

function updateGroupTargetSum() {
    const sum = portfolioGroups.reduce((s, g) => s + getTargetByGroup(g.id), 0);
    const el = document.getElementById('group-target-sum');
    const meta = document.getElementById('group-targets-meta');
    const ok = Math.abs(sum - 100) < 0.01;
    const text = `รวม ${fmtPct(sum)}` + (ok ? ' ✓' : ' ⚠');
    if (el) {
        el.textContent = text;
        el.style.color = ok ? 'var(--green)' : '#fb923c';
    }
    if (meta) meta.textContent = portfolioGroups.map(g => fmtPct(getTargetByGroup(g.id))).join(' · ');
}

function setGroupTarget(group, pct) {
    const meta = getGroupMeta(group);
    if (meta) meta.targetPct = pct;
    const assets = myPortfolio.filter(a => getAssetGroup(a) === group);
    if (!assets.length) {
        savePortfolioGroups();
        return;
    }
    const oldSum = assets.reduce((s, a) => s + (a.target || 0), 0);
    if (oldSum <= 0) {
        const each = pct / assets.length;
        assets.forEach(a => { a.target = each; });
    } else {
        const ratio = pct / oldSum;
        assets.forEach(a => { a.target = (a.target || 0) * ratio; });
    }
    savePortfolioGroups();
}

function isUserEditing() {
    const el = document.activeElement;
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
}

function updateGroupTarget(group, val) {
    const trimmed = String(val).trim();
    if (trimmed === '' || trimmed === '.' || trimmed === '-') return;
    const pct = parseFloat(trimmed);
    if (isNaN(pct) || pct < 0) return;
    setGroupTarget(group, pct);
    schedulePersistPortfolio();
    scheduleRecalculate();
}

/* บัญชี: ล็อกอินอยู่ที่หน้าหลัก (AuthGate) · ที่นี่แค่แสดงอีเมลและออกจากระบบ */
function parentAuth() { try { return /** @type {any} */ (window.parent).__investpuiAuth || null; } catch { return null; } }
function accountSignOut() {
    const a = parentAuth();
    if (!a) { showToast('ยังไม่ได้เข้าสู่ระบบ'); return; }
    if (!confirm(`ออกจากระบบ ${a.email || ''} บนเครื่องนี้?`)) return;
    a.signOut();
}
function openSettingsSheet() {
    const a = parentAuth(), em = document.getElementById('set-account-email');
    if (em) em.textContent = a?.email || 'บัญชีเดียวกับลงทุนแมน';
    renderGroupAllocationSettings();
    renderTierSettings();
    updateProfitGroupsMeta();
    document.getElementById('settings-overlay').classList.add('open');
}

function closeSettingsSheet(e) {
    if (e && e.target !== document.getElementById('settings-overlay')) return;
    document.getElementById('settings-overlay').classList.remove('open');
}

function toggleSettingsPanel(id) {
    const panel = document.getElementById(id);
    const section = panel?.closest('.settings-section');
    if (!panel || !section) return;
    const willOpen = panel.classList.contains('hidden');
    panel.classList.toggle('hidden');
    section.classList.toggle('open', willOpen);
}

updateTabUI();

const defaultTiers = [
    { type: 'profit', profitPct: 15, sellPct: 30 },
    { type: 'profit', profitPct: 25, sellPct: 30 },
    { type: 'trailing', trailingPct: 10 }
];
let profitTiers = JSON.parse(store.getItem('profitTiers')) || defaultTiers;
if (!profitTiers[2] || profitTiers[2].type !== 'trailing') {
    profitTiers = defaultTiers;
    store.setItem('profitTiers', JSON.stringify(profitTiers));
}

function renderTierSettings() {
    const el = document.getElementById('tier-settings');
    el.innerHTML = profitTiers.map((tier, i) => {
        if (tier.type === 'trailing') {
            return `<div class="tier-item">
                <div class="tier-num">ส่วน 3 · Trailing</div>
                <div class="tier-row">
                    <label>ร่วง</label>
                    <input class="setting-input" type="number" inputmode="decimal" value="${tier.trailingPct || 10}"
                        oninput="updateTier(${i}, 'trailingPct', this.value)">
                    <span class="setting-suffix">%</span>
                </div>
                <div class="peak-hint">จากจุดสูงสุด → ขายที่เหลือ</div>
            </div>`;
        }
        return `<div class="tier-item">
            <div class="tier-num">ส่วน ${i + 1}</div>
            <div class="tier-row">
                <label>กำไร</label>
                <input class="setting-input" type="number" inputmode="decimal" value="${tier.profitPct}"
                    oninput="updateTier(${i}, 'profitPct', this.value)">
                <span class="setting-suffix">%</span>
            </div>
            <div class="tier-row">
                <label>ขาย</label>
                <input class="setting-input" type="number" inputmode="decimal" value="${tier.sellPct}"
                    oninput="updateTier(${i}, 'sellPct', this.value)">
                <span class="setting-suffix">%</span>
            </div>
        </div>`;
    }).join('');
}
//#endregion 05-fx-settings.js

//#region 06-calc.js
/* หน้าปรับพอร์ต · คำนวณพอร์ต: สัญญาณ · จัดรูปตัวเลข · คำแนะนำซื้อขาย · สรุปกำไร/วันนี้
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */

function persistPortfolio() {
    const data = myPortfolio.map(a => ({
        name: a.name,
        kind: a.kind || inferKind(a.name, a.group),
        group: resolveAssetGroup(a),
        shares: a.shares || 0,
        avgCost: isCashAsset(a) ? 1 : (a.avgCost || 0),
        target: a.target || 0,
        peakValue: a.peakValue || 0,
        tiersDone: a.tiersDone || [false, false, false]
    }));
    store.setItem('myPortfolio', JSON.stringify(data));
    store.setItem('localUpdatedAt', String(Date.now()));
    scheduleCloudSave();
}

function getTargetByGroup(group) {
    const assets = myPortfolio.filter(a => getAssetGroup(a) === group);
    if (assets.length) return assets.reduce((s, a) => s + (a.target || 0), 0);
    return getGroupMeta(group)?.targetPct || 0;
}

/** @param {Asset} asset */
function getAssetGroup(asset) {
    return asset.group || inferGroup(asset.name, asset.kind);
}

/* แสดงทุกสินทรัพย์ในรายการเดียว (ไม่แยกแท็บกลุ่มแล้ว) */
/** @param {Asset} asset */
function isVisibleAsset(asset) {
    return true;
}

function updatePeakValues() {
    syncAssetValues();
    myPortfolio.forEach(a => {
        if (a.value > (a.peakValue || 0)) a.peakValue = a.value;
    });
}

function getStockData(symbol) {
    return priceCache[symbol] || /** @type {PriceEntry & Record<string, any>} */ ({});
}

function formatFvHeader(symbol) {
    // ใช้เป้านักวิเคราะห์ (เฉลี่ย) แทนราคายุติธรรมของแอป
    const fv = getStockData(symbol).fairValue;
    const target = fv?.analystTarget;
    const price = getPrice(symbol);
    if (!target) return { fv: '—', opp: '', oppCls: 'muted' };
    const up = price > 0 ? ((target - price) / price) * 100 : null;
    const fvText = fmtPx(target, { name: symbol });
    if (up == null) return { fv: fvText, opp: '', oppCls: 'muted' };
    const sign = up > 0 ? '+' : '';
    return {
        fv: fvText,
        opp: `${sign}${fmt(up, 0)}%`,
        oppCls: up > 0 ? 'gain' : up < 0 ? 'loss' : 'muted',
    };
}

/* กำไร/ขาดทุนที่จะได้ถ้าราคาขึ้น (หรือลง) ไปถึงเป้านักวิเคราะห์ คิดจากจำนวนหุ้นที่ถืออยู่ */
function fvHeaderInnerHtml(symbol, asset) {
    const h = formatFvHeader(symbol);
    if (h.fv === '—') return '';
    const oppHtml = h.opp ? ` <span class="asset-fv-opp ${h.oppCls}">${h.opp}</span>` : '';
    let gainHtml = '';
    const fv = getStockData(symbol).fairValue?.analystTarget;
    const price = getPrice(symbol);
    const shares = asset?.shares || 0;
    if (fv > 0 && price > 0 && shares > 0) {
        const gain = (fv - price) * shares;
        const sign = gain > 0 ? '+' : gain < 0 ? '−' : '';
        const cls = gain > 0 ? 'gain' : gain < 0 ? 'loss' : 'muted';
        const thbStr = '';
        const thb = thbStr ? ` <span class="thb">(${thbStr})</span>` : '';
        const label = 'ถ้าถึง';
        gainHtml = `<span class="asset-fv-gain"><span class="asset-fv-gain-label">${label}</span> <span class="${cls}">${sign}${fmtUsd(Math.abs(gain))}${thb}</span></span>`;
    }
    return `<span class="asset-fv-main">🎯 เป้า <span class="asset-fv-price">${h.fv}</span>${oppHtml}</span>${gainHtml}`;
}

function renderFvHeaderHtml(symbol, asset) {
    if (asset && isCashAsset(asset)) {
        return `<div class="asset-fv-head"><span class="asset-fv-inline muted">เงินสด</span></div>`;
    }
    return `<div class="asset-fv-head"><span class="asset-fv-inline">${fvHeaderInnerHtml(symbol, asset)}</span></div>`;
}

function updateFvHeader(card, symbol, asset) {
    if (asset && isCashAsset(asset)) return;
    const el = card.querySelector('.asset-fv-inline');
    if (!el) return;
    el.innerHTML = fvHeaderInnerHtml(symbol, asset);
}

/* สัญญาณจากแนวรับ/แนวต้าน (แยกจากการปรับสัดส่วน)
 * ราคาห่างแนวรับไม่เกิน 1% = ซื้อ · ห่างแนวต้านไม่เกิน 1% = ขาย · นอกนั้น = รอ */
/** @param {Asset} asset */
function getTradeSignal(asset) {
    if (isCashAsset(asset)) return { text: '—', sub: '', cls: 'hold' };
    const lv = computePriceLevels(asset);
    if (!lv || lv.loading || (!lv.buy && !lv.sell)) return { text: '—', sub: '', cls: 'hold' };
    if (lv.buy?.near) return { text: 'ซื้อ', sub: `ใกล้แนวรับ ${fmtPx(lv.buy.price, asset)}`, cls: 'buy' };
    if (lv.sell?.near) return { text: 'ขาย', sub: `ใกล้แนวต้าน ${fmtPx(lv.sell.price, asset)}`, cls: 'sell' };
    return { text: 'รอ', sub: lv.buy ? `ยังไม่ถึงแนวรับ ${fmtPx(lv.buy.price, asset)}` : '', cls: 'hold' };
}

/* ชิปบนแถวย่อ: ⚖ = ปรับสัดส่วน · 📍 = แนวรับ/แนวต้าน */
const STAGE_NAMES = { 1: 'ฐาน', 2: 'ขาขึ้น', 3: 'ยอด', 4: 'ขาลง' };
/** @param {Asset} asset */
function rowActsHtml(asset, action, sig) {
    const cash = isCashAsset(asset);
    let html = '';
    const st = !cash && priceCache[asset.name]?.stage;
    if (st && st.stage) html += `<span class="cr-stage st-${st.stage}" title="Stage ${st.stage} · ${STAGE_NAMES[st.stage]} (${st.bars} วัน)">S${st.stage}</span>`;
    // ชิปคำแนะนำอันเดียว: ยึดการปรับสัดส่วนเป็นหลัก · แนวรับ/ต้านใช้เสริมเมื่อไปทางเดียวกัน หรือเมื่อสัดส่วนตรงเป้าแล้ว
    // (ไม่โชว์ "ขาย" กับ "ซื้อ" พร้อมกัน) · รายละเอียดเต็มอยู่ในแถวที่กางออก
    const rb = action && action.cls !== 'hold' ? action.cls : null;
    const sr = !cash && sig && sig.cls !== 'hold' ? sig.cls : null;
    if (rb) {
        const word = rb === 'buy' ? (cash ? 'เติม' : 'ซื้อ') : (cash ? 'ลด' : 'ขาย');
        const plus = sr === rb ? (rb === 'buy' ? ' · ถึงแนวรับ' : ' · ถึงแนวต้าน') : '';
        // ช่องเดียว + = ซื้อ/เติม · − = ขาย/ลด (คำเต็มอยู่ใน title และแถวที่กางออก)
        html += `<span class="cr-act cr-dot ${rb}${plus ? ' sr-ok' : ''}" title="${word}${plus} · ปรับสัดส่วน: ${action.text}${plus && sig.sub ? ' · ' + sig.sub : ''}" aria-label="${word}${plus}">${rb === 'buy' ? '+' : '−'}</span>`;
    } else if (sr) {
        html += `<span class="cr-act cr-dot sr ${sr}" title="${sr === 'buy' ? 'ใกล้แนวรับ' : 'ใกล้แนวต้าน'} · ${sig.sub}" aria-label="${sr === 'buy' ? 'ใกล้แนวรับ' : 'ใกล้แนวต้าน'}">${sr === 'buy' ? '+' : '−'}</span>`;
    }
    return html;
}

function updateTier(index, field, val) {
    profitTiers[index][field] = parseFloat(val) || 0;
    store.setItem('profitTiers', JSON.stringify(profitTiers));
    scheduleCloudSave();
    scheduleRecalculate();
}

renderTierSettings();

let dipBuyPct = parseFloat(store.getItem('dipBuyPct')) || 10;

function usdDual(usd, sign = '') {
    return sign + fmtUsd(Math.abs(usd));
}

function thbDual(usd, sign = '') {
    return '';
}

function fmt(n, dec = 2) {
    return n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

function fmtPct(n) {
    return fmt(n, 2) + '%';
}

/* สกุลเงินที่แสดง (ปุ่ม $ / ฿ บนหัว) — เปลี่ยนแค่การแสดงผล ข้อมูลที่กรอกยังเป็นดอลลาร์ */
function isThbDisplay() {
    if (IS_FUND_PF) return displayCurrency !== 'USD';
    return displayCurrency === 'THB' && usdThbRate > 0;
}

/* ราคาต่อหุ้น / จำนวนเงินที่ต้องซื้อขาย: เป็นดอลลาร์เสมอ เพราะซื้อขายเป็นดอลลาร์ (ปุ่ม ฿ เปลี่ยนแค่มูลค่ารวม/กำไร) */
function fmtTrade(n) {
    return CUR_SIGN + fmt(n, 2);
}

function fmtUsd(n) {
    if (IS_FUND_PF) return (displayCurrency === 'USD' && usdThbRate > 0) ? '$' + fmt(n / usdThbRate, 2) : '฿' + fmt(n, 2);
    if (isThbDisplay()) return '฿' + fmt(n * usdThbRate, 2);
    return '$' + fmt(n, 2);
}

function formatInputVal(n, dec = 2) {
    if (n == null || n === '' || isNaN(n)) return '';
    return Number(n).toFixed(dec);
}

let persistDebounce = null;
function schedulePersistPortfolio() {
    clearTimeout(persistDebounce);
    persistDebounce = setTimeout(persistPortfolio, 600);
}

let recalcDebounce = null;
function scheduleRecalculate() {
    clearTimeout(recalcDebounce);
    recalcDebounce = setTimeout(recalculate, 120);
}

/** @param {Asset} asset */
function getAssetPrice(asset) {
    return getPrice(asset.name) || asset.price || 0;
}

function usdToShares(usd, asset) {
    const price = getAssetPrice(asset) * aFx(asset);
    if (!price || price <= 0 || !usd) return 0;
    return usd / price;
}

function formatShareAdvice(usd, asset) {
    const shares = usdToShares(usd, asset);
    if (!shares) return '';
    return ` · ${fmt(shares, 2)} ${aUnit(asset)}`;
}

function getAction(diff, asset) {
    if (isCashAsset(asset)) {
        if (diff > 0.01) return { cls: 'buy', text: `เติม ${fmtTrade(diff)}` };
        if (diff < -0.01) return { cls: 'sell', text: `ลด ${fmtTrade(Math.abs(diff))}` };
        return { cls: 'hold', text: 'พอดี' };
    }
    const sharePart = formatShareAdvice(Math.abs(diff), asset);
    if (diff > 0.01) return { cls: 'buy', text: `ซื้อ ${fmtTrade(diff)}${sharePart}` };
    if (diff < -0.01) return { cls: 'sell', text: `ขาย ${fmtTrade(Math.abs(diff))}${sharePart}` };
    return { cls: 'hold', text: 'สมดุล' };
}

/* แถวเงินสดหลายสกุล → แสดงเป็นก้อนเดียว "เงินสด" (มูลค่ารวม · ฿ + $) · แตะเปิดเติม/ถอนได้ทั้ง 2 สกุล */
function mergeCashRows(assets) {
    const cash = assets.filter(x => isCashAsset(x.asset));
    if (cash.length < 2) return assets;
    const main = cash.find(x => isThbCash(x.asset)) || cash[0];
    const value = cash.reduce((s, x) => s + (x.asset.value || 0), 0);
    const act = cash.find(x => x.action && x.action.cls !== 'hold')?.action || { cls: 'hold', text: 'พอดี' };
    const combo = { name: 'เงินสด', kind: 'cash', group: main.asset.group, shares: value, value, cost: value, target: cashTargetTotal(), avgCost: 1, _combo: true, _parts: cash.map(x => x.asset) };
    const merged = { ...main, asset: combo, curPct: cash.reduce((s, x) => s + x.curPct, 0), action: act, cost: 0, profit: 0, profitPct: 0 };
    return assets.filter(x => !isCashAsset(x.asset) || x === main).map(x => (x === main ? merged : x));
}

/* เงินสดทุกสกุล (USD + THB) ใช้เป้าร่วมกัน */
function cashTargetTotal() { return myPortfolio.filter(isCashAsset).reduce((s, a) => s + (a.target || 0), 0); }

function computePortfolio() {
    updatePeakValues();
    let totalValue = 0, totalTarget = 0;
    myPortfolio.forEach(a => {
        totalValue += a.value;
        totalTarget += a.target;
    });

    const assets = myPortfolio.map((asset, index) => {
        const curPct = totalValue > 0 ? (asset.value / totalValue) * 100 : 0;
        const ideal = totalValue * (asset.target / 100);
        const diff = ideal - asset.value;
        const cost = asset.cost || 0;
        const profit = cost > 0 ? asset.value - cost : 0;
        const profitPct = cost > 0 ? (profit / cost) * 100 : 0;
        const tradeSignal = getTradeSignal(asset);
        return { index, asset, curPct, ideal, diff, action: getAction(diff, asset), cost, profit, profitPct, tradeSignal };
    });

    // เงินสดรวม: เทียบยอดรวม USD+THB กับเป้ารวม · ขาด → เติมที่แถวบาท (เงินเข้าเป็นบาท) · เกิน → ลดที่แถวที่มีเงินมากสุด
    const cashRows = assets.filter(x => isCashAsset(x.asset));
    if (cashRows.length > 1) {
        const cv = cashRows.reduce((s, x) => s + (x.asset.value || 0), 0);
        const ct = cashRows.reduce((s, x) => s + (x.asset.target || 0), 0);
        const diff = totalValue * ct / 100 - cv;
        const pick = diff > 0
            ? (cashRows.find(x => isThbCash(x.asset)) || cashRows[0])
            : cashRows.reduce((a, b) => ((b.asset.value || 0) > (a.asset.value || 0) ? b : a));
        const pct = totalValue > 0 ? cv / totalValue * 100 : 0;
        cashRows.forEach(x => {
            x.diff = x === pick ? diff : 0;
            x.ideal = (x.asset.value || 0) + x.diff;
            x.action = x === pick ? getAction(diff, x.asset) : { cls: 'hold', text: 'พอดี' };
            // แถวบาท: บอกจำนวนเป็นบาท
            if (x === pick && isThbCash(x.asset) && Math.abs(diff) > 0.01 && fxRateNow() > 0) x.action = { cls: diff > 0 ? 'buy' : 'sell', text: `${diff > 0 ? 'เติม' : 'ลด'} ฿${fmt(Math.abs(diff) * fxRateNow(), 0)}` };
        });
    }

    return { totalValue, totalTarget, assets };
}

function formatProfit(profit, profitPct) {
    const sign = profit >= 0 ? '+' : '';
    const cls = profit >= 0 ? 'gain' : 'loss';
    return { text: `${sign}${fmtPct(profitPct)} (${fmtUsd(Math.abs(profit))})`, cls };
}

/* ต้นทุนและกำไร/ขาดทุนรวม — ไม่รวมเงินสด, ไม่รวมตัวที่ยังไม่มีราคาหรือยังไม่ได้ใส่ต้นทุน */
function computeProfitSummary() {
    let cost = 0, value = 0, pending = 0, noCost = 0;
    myPortfolio.forEach(a => {
        if (isCashAsset(a) || !(a.shares > 0)) return;
        const price = getAssetPrice(a);
        if (!(price > 0)) { pending++; return; }
        if (!(a.avgCost > 0)) { noCost++; return; }
        cost += a.shares * a.avgCost * aFx(a);
        value += a.shares * price * aFx(a);
    });
    const profit = value - cost;
    const pct = cost > 0 ? (profit / cost) * 100 : 0;
    return { cost, value, profit, pct, pending, noCost };
}

/* เปลี่ยนแปลงจากวันก่อนทั้งพอร์ต: รวมมูลค่าที่ขึ้น/ลงของแต่ละตัว ÷ มูลค่าเมื่อวาน (รวมเงินสด) */
function computeDayChange() {
    let now = 0, change = 0, known = 0, open = false;
    myPortfolio.forEach(a => {
        const v = a.value || 0;
        if (!(v > 0)) return;
        now += v;
        if (isCashAsset(a)) return;
        const pc = priceCache[a.name];
        const pct = pc?.changePercent;
        if (!Number.isFinite(pct)) return;
        change += v - v / (1 + pct / 100);
        known += v;
        if (pc.marketState === 'REGULAR') open = true;
    });
    const prev = now - change;
    return { change, pct: prev > 0 ? (change / prev) * 100 : 0, known, open };
}
function updateDayChange() {
    const el = document.getElementById('hero-day');
    if (!el) return;
    const { change, pct, known, open } = computeDayChange();
    const mascot = document.getElementById('hero-mascot');
    if (!(known > 0)) {
        el.hidden = true;
        // ยังไม่รู้ % วันนี้ (เช่น กองทุนที่ยังไม่มี NAV ก่อนหน้า) → แพะท่านิ่งไปก่อน
        if (mascot) {
            let m = mascot.dataset.mood;
            if (!m) { try { m = localStorage.getItem('heroMood:' + activePortfolioId); } catch { /* ignore */ } }
            m = m || 'flat';
            if (mascot.dataset.mood !== m) { mascot.dataset.mood = m; mascot.src = mascotSrc(m); }
            mascot.hidden = false; const h = mascot.closest('.hero'); if (h) h.dataset.mood = m; if (heroFx) heroFx.set(m);
        }
        return;
    }
    const up = change >= 0;
    // ตัวการ์ตูนตามอารมณ์พอร์ตวันนี้: ขึ้น ≥1% จรวด · ลง ≤−1% ร่มกันฝน · นิ่ง ๆ จิบกาแฟ
    if (mascot) {
        const mood = pct >= 1 ? 'up' : pct <= -1 ? 'down' : 'flat';
        if (mascot.dataset.mood !== mood) { mascot.dataset.mood = mood; mascot.src = mascotSrc(mood); try { localStorage.setItem('heroMood:' + activePortfolioId, mood); } catch { /* ignore */ } }
        const hero = mascot.closest('.hero'); if (hero) hero.dataset.mood = mood;
        if (heroFx) heroFx.set(mood);
        mascot.hidden = false;
    }
    const label = IS_FUND_PF ? 'NAV ล่าสุด' : open ? 'วันนี้' : 'ปิดล่าสุด';
    el.hidden = false;
    el.className = `hero-day ${up ? 'gain' : 'loss'}`;
    el.title = IS_FUND_PF ? 'เทียบ NAV ล่าสุดกับวันก่อน ทั้งพอร์ต' : open ? 'เปลี่ยนแปลงจากราคาปิดเมื่อวาน ทั้งพอร์ต (ตลาดเปิดอยู่)' : 'เปลี่ยนแปลงของวันทำการล่าสุด ทั้งพอร์ต';
    el.innerHTML = `<span class="hd-tag">${label}</span><b>${up ? '+' : '−'}${fmt(Math.abs(pct), 2)}%</b> <span class="hd-amt">${up ? '+' : '−'}${fmtUsd(Math.abs(change))}</span>`;
}

function updateProfitSummary() {
    updateDayChange();
    const box = document.getElementById('pl-box');
    const pctEl = document.getElementById('pl-pct');
    const amountEl = document.getElementById('pl-amount');
    const noteEl = document.getElementById('pl-note');
    const costEl = document.getElementById('cost-value');
    const costThbEl = document.getElementById('cost-thb');
    if (!box || !pctEl || !amountEl || !noteEl || !costEl || !costThbEl) return;
    const { cost, profit, pct, pending, noCost } = computeProfitSummary();
    const cls = cost > 0 ? (profit > 0 ? ' gain' : profit < 0 ? ' loss' : '') : '';
    box.className = 'hero-pl summary-pl' + cls;
    if (cost > 0) {
        const sign = profit > 0 ? '+' : profit < 0 ? '−' : '';
        pctEl.textContent = `${sign}${fmt(Math.abs(pct), 2)}%`;
        const thbStr = '';
        amountEl.innerHTML = `<span class="usd">${usdDual(profit, sign)}</span>`
            + (thbStr ? ` <span class="thb">${thbDual(profit, sign)}</span>` : '');
        costEl.innerHTML = usdDual(cost);
        costThbEl.innerHTML = thbDual(cost);
    } else {
        pctEl.textContent = '—';
        amountEl.textContent = 'ใส่ราคาทุนเพื่อดูกำไร';
        costEl.textContent = '—';
        costThbEl.textContent = '';
    }
    const notes = [];
    if (pending) notes.push(`รอราคา ${pending} ตัว`);
    if (noCost) notes.push(`ไม่ได้ใส่ทุน ${noCost} ตัว`);
    noteEl.textContent = notes.join(' · ');
    noteEl.hidden = !notes.length;
    box.title = 'คิดจากหุ้นที่มีจำนวนและราคาทุน ไม่รวมเงินสด';
}

function updateSummary(totalValue, totalTarget) {
    const totalEl = document.getElementById('total-value');
    totalEl.textContent = fmtUsd(totalValue);
    revealOnce(totalEl, 'hero');
    const thbEl = document.getElementById('total-value-thb');
    if (thbEl) {
        thbEl.innerHTML = thbDual(totalValue);
    }

    updateProfitSummary();

    const targetBox = document.getElementById('target-box');
    const targetEl = document.getElementById('target-status');
    targetBox.className = totalTarget === 100 ? 'ok' : 'warn';
    targetEl.textContent = fmt(totalTarget, Number.isInteger(Math.round(totalTarget * 100) / 100) ? 0 : 2) + '%' + (Math.abs(totalTarget - 100) > 0.005 ? ' ⚠' : ' ✓');
    renderTargetRing(totalTarget);
    // รายละเอียดแยกกลุ่มดูได้ที่แท็บด้านล่าง — เก็บไว้เป็น tooltip
    targetBox.title = 'เป้าหมายรวม · ' + portfolioGroups
        .map(g => `${getGroupLabel(g.id)} ${fmtPct(getTargetByGroup(g.id))}`)
        .join(' · ');
    updateTabUI();
    renderPlanCard();
}

function recalculate() {
    const { totalValue, totalTarget, assets: rawAssets } = computePortfolio();
    const assets = mergeCashRows(rawAssets);
    updateSummary(totalValue, totalTarget);
    updateTabUI();

    assets.forEach(({ index, curPct, ideal, action, cost, profitPct, tradeSignal, asset }) => {
        const card = document.querySelector(`.asset-card[data-index="${index}"]`);
        if (!card) return;

        paintBucket(card, asset);
        const crPct = card.querySelector('.cr-pct');
        if (crPct) crPct.innerHTML = crPctHtml(asset, curPct);
        const crTime = card.querySelector('.cr-time');
        if (crTime) crTime.innerHTML = timeLineHtml(asset);
        const crPrice = card.querySelector('.cr-price');
        if (crPrice) crPrice.innerHTML = crPriceHtml(asset);
        const crAlloc = card.querySelector('.cr-alloc');
        if (crAlloc) crAlloc.innerHTML = crAllocHtml(asset, curPct);
        const crValue = card.querySelector('.cr-value');
        if (crValue) crValue.innerHTML = crValueHtml(asset);
        const crProfit = card.querySelector('.cr-profit');
        if (crProfit) crProfit.innerHTML = crProfitHtml(asset, cost, asset.value - cost, profitPct);
        const targetPctEl = card.querySelector('.asset-target-pct');
        if (targetPctEl) targetPctEl.textContent = fmtPct(asset.target || 0);
        const pctEl = card.querySelector('.asset-pct');
        if (pctEl) pctEl.textContent = fmtPct(curPct);
        const sharesEl = card.querySelector('.asset-shares');
        if (sharesEl) sharesEl.textContent = formatSharesLabel(asset);
        const valueCell = card.querySelector('.cell-value');
        if (valueCell) valueCell.innerHTML = valueCellHtml(asset);
        const profitCell = card.querySelector('.cell-profit');
        if (profitCell) profitCell.innerHTML = profitCellHtml(asset, cost, asset.value - cost, profitPct);
        const dtGrid = card.querySelector('.dt-grid');
        if (dtGrid) dtGrid.innerHTML = detailStatsHtml(asset);
        const priceCell = card.querySelector('.cell-price');
        if (priceCell) priceCell.innerHTML = priceCellHtml(asset);

        updateFvHeader(card, asset.name, asset);

        const levelsEl = card.querySelector('.asset-levels');
        if (levelsEl) levelsEl.innerHTML = renderPriceLevelsInner(asset);
        const adviceEl = card.querySelector('.asset-advice');
        if (adviceEl) adviceEl.innerHTML = renderAdviceInner(tradeSignal, action);
        const actsEl = card.querySelector('.cr-acts');
        if (actsEl) actsEl.innerHTML = rowActsHtml(asset, action, tradeSignal);
    });

    if (assetSheetIndex != null) {
        const item = assets.find(a => a.index === assetSheetIndex);
        if (item) updateAssetSheetLive({ ...item, asset: item.asset });
    }

    if (document.getElementById('settings-overlay')?.classList.contains('open')) {
        updateGroupTargetSum();
    }
}
//#endregion 06-calc.js

//#region 07-assets-ui.js
/* หน้าปรับพอร์ต · หน้าตาสินทรัพย์: หน้ารายละเอียด · การ์ด/แถว · โลโก้ · เรียง · เพิ่ม/ลบ
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */

let assetSheetIndex = null;

/* แผ่นของสินทรัพย์: 'trade' = ซื้อ/ขาย (เงินสด: เติม/ถอน) · 'settings' = ตั้งค่า */
let assetSheetMode = 'settings';
function openAssetSheet(index, mode = 'settings') {
    buyPlanBudget = null;
    assetSheetIndex = index;
    assetSheetMode = mode;
    const a = myPortfolio[index];
    document.getElementById('asset-sheet-title').textContent = mode === 'trade'
        ? (isCashAsset(a) && myPortfolio.filter(isCashAsset).length > 1 ? 'เงินสด · เติม/ถอน' : `${a.name} · ${isCashAsset(a) ? 'เติม/ถอน' : 'ซื้อ/ขาย'}`)
        : (isCashAsset(a) && myPortfolio.filter(isCashAsset).length > 1 ? 'เงินสด' : a.name);
    refreshAssetSheet();
    document.getElementById('asset-overlay').classList.add('open');
}

/* ลากคลุมข้อความในช่องพิมพ์แล้วปล่อยนิ้ว/เมาส์นอกกล่อง = ไม่ใช่การกดพื้นหลัง → อย่าปิดแผ่น */
let pressStartTarget = null;
document.addEventListener('pointerdown', e => { pressStartTarget = e.target; }, true);
document.addEventListener('click', e => {
    const t = /** @type {Element} */ (e.target);
    if (t && t.classList && t.classList.contains('overlay') && pressStartTarget !== t) { e.stopPropagation(); e.preventDefault(); }
}, true);

function closeAssetSheet(e) {
    if (e && e.target !== document.getElementById('asset-overlay')) return;
    document.getElementById('asset-overlay').classList.remove('open');
    assetSheetIndex = null;
}

function refreshAssetSheet() {
    if (assetSheetIndex == null) return;
    const { assets } = computePortfolio();
    const item = assets.find(a => a.index === assetSheetIndex);
    if (!item) return;
    document.getElementById('asset-sheet-body').innerHTML = renderAssetSheetBody(item);
    updateAvgCalc();
}

function updateAssetSheetLive({ cost, profit, profitPct, tradeSignal, asset, action }) {
    if (asset && isCashAsset(asset)) {
        const adviceEl = document.getElementById('asset-sheet-advice');
        if (adviceEl) {
            adviceEl.textContent = action ? action.text : '—';
        }
        return;
    }
    const profitFmt = cost > 0 ? formatProfit(profit, profitPct) : { text: '—', cls: '' };
    const profitEl = document.getElementById('asset-sheet-profit');
    if (profitEl) {
        profitEl.textContent = profitFmt.text;
        profitEl.className = 'cell-value asset-profit ' + profitFmt.cls;
    }
    const adviceEl = document.getElementById('asset-sheet-advice');
    if (adviceEl) {
        adviceEl.textContent = action ? action.text : '—';
        adviceEl.style.display = '';
    }
}

function renderGroupSelectHtml(index, asset) {
    return ''; // ไม่แยกกลุ่มแล้ว
    const cur = getAssetGroup(asset);
    const opts = portfolioGroups.map(g =>
        `<option value="${g.id}"${g.id === cur ? ' selected' : ''}>${getGroupLabel(g.id)}</option>`
    ).join('');
    return `<div class="asset-sheet-field">
        <label>ย้ายไปกลุ่ม</label>
        <select class="asset-group-select" onchange="updateAssetGroup(${index}, this.value)">${opts}</select>
    </div>`;
}

function updateAssetGroup(index, newGroup) {
    if (!portfolioGroups.some(g => g.id === newGroup)) return;
    const asset = myPortfolio[index];
    const oldGroup = getAssetGroup(asset);
    if (oldGroup === newGroup) return;
    const name = asset.name;
    const sheetOpen = assetSheetIndex === index;
    asset.group = newGroup;
    if (isCashGroup(newGroup)) {
        asset.kind = 'cash';
        asset.avgCost = 1;
    } else if (isCashGroup(oldGroup) || asset.kind === 'cash') {
        asset.kind = inferKind(asset.name, newGroup);
        if (asset.avgCost === 1) asset.avgCost = 0;
    }
    sortPortfolioByGroup();
    syncAssetValues();
    persistPortfolio();
    scheduleCloudSave();
    if (sheetOpen) {
        assetSheetIndex = myPortfolio.findIndex(a => a.name === name);
        refreshAssetSheet();
    }
    renderAndCalculate();
}

function renderAssetSheetBody({ index, asset, cost, profit, profitPct, tradeSignal, action }) {
    const doneBtn = `<button class="btn-settings-done" type="button" onclick="closeAssetSheet()">เสร็จสิ้น</button>`;
    if (assetSheetMode === 'trade') {
        return (isCashAsset(asset)
            ? myPortfolio.map((a, i) => ({ a, i })).filter(x => isCashAsset(x.a)).sort((x, y) => (isThbCash(y.a) ? 1 : 0) - (isThbCash(x.a) ? 1 : 0)).map(x => renderCashBox(x.i, x.a)).join('')
            : renderTradeBox(index, asset) + renderBuyPlan(asset) + renderAvgCalc(asset)) + doneBtn;
    }
    if (isCashAsset(asset)) {
        const adviceText = action ? action.text : '—';
        return `
        ${renderGroupSelectHtml(index, asset)}
        <div class="asset-sheet-grid">
            ${myPortfolio.map((a, i) => ({ a, i })).filter(x => isCashAsset(x.a)).sort((x, y) => (isThbCash(y.a) ? 1 : 0) - (isThbCash(x.a) ? 1 : 0)).map(({ a, i }) => `
            <div class="asset-sheet-field">
                <label>${isThbCash(a) ? 'บาท (฿)' : `ดอลลาร์ (${CUR_SIGN})`}</label>
                <input type="text" inputmode="decimal" value="${a.shares ? formatSharesInput(a.shares) : ''}" placeholder="0.00" autocomplete="off"
                    oninput="updateAsset(${i}, 'shares', this.value)">
            </div>`).join('')}
            <p class="cash-fix-note">แก้ยอดตรงนี้ = แก้ตัวเลขเฉย ๆ ไม่ส่งลงทุนแมน</p>
            <div class="asset-sheet-field">
                <label>เป้าเงินสดรวม (%)</label>
                <input type="text" inputmode="decimal" value="${cashTargetTotal() ? formatInputVal(cashTargetTotal()) : ''}" placeholder="0.00" autocomplete="off"
                    oninput="updateAsset(${index}, 'target', this.value)">
            </div>
            <div class="asset-sheet-field">
                <label>ปรับสัดส่วน</label>
                <div class="setting-hint asset-sheet-advice" id="asset-sheet-advice">${adviceText}</div>
            </div>
        </div>
        <button class="btn-settings-done" type="button" onclick="closeAssetSheet()">เสร็จสิ้น</button>`;
    }
    const role = getAssetRole(asset.name);
    const profitFmt = cost > 0 ? formatProfit(profit, profitPct) : { text: '—', cls: '' };
    const adviceText = action ? action.text : '—';
    return `
        ${role ? `<div class="setting-hint" style="margin-bottom:12px">${role}</div>` : ''}
        ${renderGroupSelectHtml(index, asset)}
        <div class="asset-sheet-grid">
            <div class="asset-sheet-field">
                <label>จำนวน${aUnit(asset)}</label>
                <input type="text" inputmode="decimal" value="${asset.shares ? formatSharesInput(asset.shares) : ''}" placeholder="0.00" autocomplete="off"
                    oninput="updateAsset(${index}, 'shares', this.value)">
            </div>
            <div class="asset-sheet-field">
                <label>ต้นทุนเฉลี่ย/${aUnit(asset)} (${aSign(asset)})</label>
                <input type="text" inputmode="decimal" value="${asset.avgCost ? formatInputVal(asset.avgCost, aDec(asset)) : ''}" placeholder="0.00" autocomplete="off"
                    oninput="updateAsset(${index}, 'avgCost', this.value)">
            </div>
            <div class="asset-sheet-field">
                <label>เป้าหมายสัดส่วน (%)</label>
                <input type="text" inputmode="decimal" value="${asset.target ? formatInputVal(asset.target) : ''}" placeholder="0.00" autocomplete="off"
                    oninput="updateAsset(${index}, 'target', this.value)">
            </div>
            ${showProfitTaking() || tradeSignal.cls !== 'hold' ? `
            <div class="asset-sheet-field">
                <label>กำไร/ขาดทุน</label>
                <div class="buy-item"><span class="cell-value asset-profit ${profitFmt.cls}" id="asset-sheet-profit">${profitFmt.text}</span></div>
                <div class="setting-hint asset-sheet-advice" id="asset-sheet-advice" style="margin-top:8px">${adviceText}</div>
            </div>` : ''}
        </div>
        <button class="btn-settings-done" type="button" onclick="closeAssetSheet()">เสร็จสิ้น</button>`;
}

function fmtShares(n) {
    return (n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
}
function formatSharesInput(n) {
    return Number(n).toFixed(2);
}

/** @param {Asset} asset */
function formatSharesLabel(asset) {
    if (isCashAsset(asset)) return '';
    return asset.shares > 0 ? `${fmtShares(asset.shares)} ${aUnit(asset)}` : `ยังไม่มี${aUnit(asset)}`;
}

/* เนื้อหาช่อง ราคา / มูลค่า บนการ์ด — ดอลลาร์ตัวหลัก, บาทบรรทัดรอง */
function thbInline(usd, sign = '', cls = '') {
    const t = thbDual(usd, sign);
    return t ? ` <span class="stat-thb-inline ${cls}">${t}</span>` : '';
}

/** @param {Asset} asset */
function priceCellHtml(asset) {
    const price = getPrice(asset.name);
    const priceText = price > 0 ? fmtPx(price, asset) : (priceCache[asset.name]?.error ? 'ไม่พบ' : '…');
    const costHtml = asset.avgCost > 0
        ? `ทุน ${fmtPx(asset.avgCost, asset)}`
        : 'ยังไม่ใส่ทุน';
    return `<span class="stat-line"><span class="stat-num asset-price hi">${priceText}</span></span>`
        + `<span class="stat-line stat-sub muted asset-cost">${costHtml}</span>`
        + extLineHtml(asset);
}

/** @param {Asset} asset */
function valueCellHtml(asset) {
    const totalCost = !isCashAsset(asset) && asset.avgCost > 0 && asset.shares > 0 ? (asset.cost || 0) : 0;
    return `<span class="stat-line"><span class="stat-num asset-value">${usdDual(asset.value)}</span>${thbInline(asset.value)}</span>`
        + (totalCost > 0
            ? `<span class="stat-line stat-sub muted asset-total-cost">ทุน ${usdDual(totalCost)}${thbInline(totalCost)}</span>`
            : '');
}

/** @param {Asset} asset */
function profitCellHtml(asset, cost, profit, profitPct) {
    if (!(cost > 0)) return `<span class="stat-num muted">—</span><span class="stat-sub muted">ยังไม่ใส่ทุน</span>`;
    if (!(getPrice(asset.name) > 0)) return `<span class="stat-num muted">…</span>`;
    const sign = profit > 0 ? '+' : profit < 0 ? '−' : '';
    const cls = profit > 0 ? 'gain' : profit < 0 ? 'loss' : 'muted';
    return `<span class="stat-num asset-pl ${cls}">${sign}${fmt(Math.abs(profitPct), 2)}%</span>`
        + `<span class="stat-line"><span class="stat-sub ${cls}">${usdDual(profit, sign)}</span>${thbInline(profit, sign, cls)}</span>`;
}

/* แยก 2 สัญญาณ: ⚖ ปรับสัดส่วน (ให้ตรงเป้า) · 📍 แนวรับ/ต้าน (จังหวะราคา) */
function renderAdviceInner(tradeSignal, action) {
    const item = (cls, label, text, tcls, sub) =>
        `<div class="advice-item ${cls}"><span class="advice-label">${label}</span> <span class="advice-text ${tcls}">${text}</span>${sub ? ` <span class="advice-sub">${sub}</span>` : ''}</div>`;
    return item('rb', '⚖ ปรับสัดส่วน', action.text, action.cls);
}

/* ซื้อไม่เกิน = แนวรับใกล้สุดใต้ราคา, ขาย = แนวต้านใกล้สุดเหนือราคา
 * ใช้โหมดเดียวกับหน้าวิเคราะห์หุ้น (ถือยาว = swing, เทรดสั้น = pivot) */
function getSrMode() {
    try {
        return localStorage.getItem('stock-sr-mode') === 'pivot' ? 'pivot' : 'swing';
    } catch {
        return 'swing';
    }
}

/** @param {Asset} asset */
function computePriceLevels(asset) {
    if (isCashAsset(asset)) return null;
    const sr = priceCache[asset.name]?.srLevels?.[getSrMode()];
    if (!sr) return { loading: !priceCache[asset.name], buy: null, sell: null };
    const fv = getStockData(asset.name).fairValue?.analystTarget || null;
    const price = getPrice(asset.name);
    const near = lv => lv && price > 0 && Math.abs(price - lv.price) / lv.price <= 0.01;
    return {
        buy: sr.support ? { ...sr.support, aboveFv: fv > 0 && sr.support.price > fv, near: near(sr.support) } : null,
        sell: sr.resistance ? { ...sr.resistance, near: near(sr.resistance) } : null
    };
}

/** @param {Asset} asset */
function renderPriceLevelsInner(asset) {
    const lv = computePriceLevels(asset);
    if (!lv || lv.loading) return '';
    const price = getPrice(asset.name);
    const tile = (cls, label, level, nearTxt) => {
        if (!level) return `<div class="lv-tile ${cls}"><span class="lv-label">${label}</span><b class="lv-price muted">—</b></div>`;
        const d = price > 0 ? ((level.price - price) / price) * 100 : null;
        const sub = level.near ? `<small class="lv-near">✓ ${nearTxt}</small>`
            : level.aboveFv ? `<small class="lv-warn">⚠ เกินเป้า</small>`
            : d != null ? `<small>${d > 0 ? '+' : '−'}${fmt(Math.abs(d), 1)}%</small>` : '';
        return `<div class="lv-tile ${cls}${level.near ? ' near' : ''}"><span class="lv-label">${label}</span><b class="lv-price">${fmtPx(level.price, asset)}</b>${sub}</div>`;
    };
    return tile('lv-buy', 'ซื้อ', lv.buy, 'ใกล้แล้ว') + tile('lv-sell', 'ขาย', lv.sell, 'ใกล้แล้ว');
}

/* รายละเอียดเมื่อกางแถว: เฉพาะข้อมูลที่แถวยังไม่มี (มูลค่า/กำไร/สัดส่วน อยู่บนแถวแล้ว) */
/** @param {Asset} asset */
function detailStatsHtml(asset) {
    if (isCashAsset(asset)) return '';
    const price = getPrice(asset.name);
    const shares = asset.shares || 0;
    const totalCost = shares > 0 && asset.avgCost > 0 ? shares * asset.avgCost : 0;
    const cell = (label, value, sub = '') => `<div class="dt-cell"><span class="dt-label">${label}</span><b class="dt-value">${value}</b>${sub}</div>`;
    const pc = priceCache[asset.name] || /** @type {PriceEntry} */ ({});
    const navSub = pc.navDate ? `<small class="dt-sub">${new Date(pc.navDate).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}${Number.isFinite(pc.changePercent) ? ` · <span class="${pc.changePercent >= 0 ? 'gain' : 'loss'}">${pc.changePercent >= 0 ? '+' : ''}${fmt(pc.changePercent, 2)}%</span>` : ''}</small>` : '';
    const px = n => fmtPx(n, asset);
    const vsCost = price > 0 && asset.avgCost > 0 ? (price / asset.avgCost - 1) * 100 : null;
    const costSub = vsCost != null ? `<small class="dt-sub ${vsCost >= 0 ? 'gain' : 'loss'}">${vsCost >= 0 ? '+' : '−'}${fmt(Math.abs(vsCost), 1)}%</small>` : '';
    return cell(isFundAsset(asset) ? 'NAV' : 'ราคา', price > 0 ? px(price) : (pc.error ? 'ไม่พบ' : '…'), navSub)
        + cell('ทุน', asset.avgCost > 0 ? px(asset.avgCost) : '—', costSub)
        + cell(aUnit(asset), shares > 0 ? fmtShares(shares) : '—');
}

function renderAssetCard(index, asset, curPct, ideal, cost, profit, profitPct, tradeSignal, action) {
    const cash = isCashAsset(asset);
    return `
            ${cash ? '' : `<div class="dt-grid">${detailStatsHtml(asset)}</div>
            <div class="asset-levels">${renderPriceLevelsInner(asset)}</div>`}
            <div class="asset-advice">${renderAdviceInner(tradeSignal, action)}</div>`;
}

function renderAssetGrid(index, asset, curPct, ideal, profitFmt, cost, profit, profitPct, tradeSignal, action) {
    return renderAssetCard(index, asset, curPct, ideal, cost, profit, profitPct, tradeSignal, action);
}

/* ส่วนบนของแถว (แสดงตอนพับ) — ใช้ทั้งตอนวาดใหม่และตอนอัปเดตสด */
/** @param {Asset} asset */
function crPctHtml(asset, curPct) {
    // เงินสด: แสดงสัดส่วนรวม USD+THB เทียบเป้ารวม (ทั้ง 2 แถวเหมือนกัน)
    if (isCashAsset(asset) && myPortfolio.filter(isCashAsset).length > 1) {
        const tv = myPortfolio.reduce((s, a) => s + (a.value || 0), 0);
        const cv = myPortfolio.filter(isCashAsset).reduce((s, a) => s + (a.value || 0), 0);
        const c1 = n => (n || 0).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
        return `<span title="เงินสดรวม USD + THB">${c1(tv > 0 ? cv / tv * 100 : 0)} <span class="cr-target">/ ${c1(cashTargetTotal())} · รวม</span></span>`;
    }
    const b = assetBucket(asset);
    const ico = b ? `<i class="cr-bucket" style="background:${PLAN_BUCKETS[b.bucket].color}" title="${PLAN_BUCKETS[b.bucket].name}${b.reason ? ' · ' + b.reason : ''}"></i>` : '';
    // แถวย่อ: ทศนิยม 1 ตำแหน่ง ให้มีที่วางคะแนนข้างชื่อ (ค่าละเอียดอยู่ในแถวที่กางออก)
    const p1 = n => (n || 0).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
    return `${ico}<span title="${fmtPct(curPct)} / เป้า ${fmtPct(asset.target || 0)}">${p1(curPct)} <span class="cr-target">/ ${p1(asset.target || 0)}</span></span>`;
}

/* คอลัมน์สัดส่วน (เห็นบนคอม): แถบตอนนี้ + ขีดเป้า */
/** @param {Asset} asset */
function crAllocHtml(asset, curPct) {
    const b = assetBucket(asset);
    const color = b ? PLAN_BUCKETS[b.bucket].color : 'var(--ui-accent)';
    const tgt = asset.target || 0;
    const scale = Math.max(curPct, tgt, 1) * 1.15;
    const gap = curPct - tgt;
    const tone = Math.abs(gap) < 1 ? 'ok' : gap > 0 ? 'over' : 'under';
    return `<span class="al-nums"><b>${fmt(curPct, 1)}%</b><small>เป้า ${fmt(tgt, 1)}%</small><em class="${tone}">${tone === 'ok' ? '' : (gap > 0 ? '+' : '−') + fmt(Math.abs(gap), 1)}</em></span>
        <span class="al-track"><i style="width:${Math.min(100, curPct / scale * 100)}%;background:${color}"></i><b style="left:${Math.min(100, tgt / scale * 100)}%"></b></span>`;
}

/* ราคาก่อนเปิด/หลังปิด (หุ้นสหรัฐ) จากราคาสด — แสดงเป็นบรรทัดเล็ก แบบเดียวกับหน้า Watchlist */
/** @param {Asset} asset */
function extLineHtml(asset) {
    if (isCashAsset(asset)) return '';
    const e = priceCache[asset.name]?.ext;
    if (!e || !(e.price > 0) || !Number.isFinite(e.changePercent)) return '';
    const up = e.changePercent >= 0;
    // มูลค่าที่เปลี่ยนจากราคาปิดปกติ ตามจำนวนหุ้นที่ถือ
    const extValue = (asset.shares || 0) * e.price * aFx(asset);
    const amt = extValue > 0 ? extValue - extValue / (1 + e.changePercent / 100) : 0;
    return `<small class="cr-ext ${up ? 'gain' : 'loss'}" title="${e.session === 'pre' ? 'ราคาก่อนตลาดเปิด' : 'ราคาหลังตลาดปิด'}">${extIco(e.session)} ${fmtPx(e.price, asset)} <i class="cr-chg">${up ? '+' : ''}${fmt(e.changePercent, 2)}%</i>${amt ? `<em class="cr-amt"> (${up ? '+' : '−'}${fmtUsd(Math.abs(amt))})</em>` : ''}</small>`;
}

/** @param {Asset} asset */
function crValueHtml(asset) {
    if (asset._combo) {
        // ตัวใหญ่ = สกุลที่เลือกดู · บรรทัดล่าง = อีกสกุล (ดูเป็นบาท → ≈ $ · ดูเป็นดอลลาร์ → ฿)
        const rate = fxRateNow();
        const other = !(asset.value > 0) ? 'ยังไม่มีเงินสด'
            : isThbDisplay() ? `≈ $${fmt(asset.value, 2)}`
            : (rate > 0 ? `≈ ฿${fmt(asset.value * rate, 0)}` : '');
        return `<b>${fmtUsd(asset.value || 0)}</b><small>${other}</small>`;
    }
    const other = IS_FUND_PF
        ? (displayCurrency === 'USD' ? `≈ ฿${fmt(asset.value || 0, 0)}` : (usdThbRate > 0 ? `≈ $${fmt((asset.value || 0) / usdThbRate, 2)}` : ''))
        : isThbDisplay()
        ? `≈ $${fmt(asset.value || 0, 2)}`
        : (usdThbRate > 0 ? (IS_FUND_PF ? `≈ $${fmt((asset.value || 0) / usdThbRate, 2)}` : `≈ ฿${fmt((asset.value || 0) * usdThbRate, 0)}`) : '');
    return `<b>${fmtUsd(asset.value || 0)}</b><small>${other}</small>`;
}

/** @param {Asset} asset */
function crProfitHtml(asset, cost, profit, profitPct) {
    // บรรทัดที่ 3 แสดงอย่างเดียว: ช่วงก่อนเปิด/หลังปิด = ราคานอกเวลา · ไม่งั้น = เปลี่ยนแปลงของวัน
    return crProfitMain(asset, cost, profit, profitPct) + timeLineHtml(asset);
}
/* คอลัมน์ราคา (คอม): ราคา + ป้ายช่วงเวลา และ % (หลังปิด/ก่อนเปิด ถ้ามี ไม่งั้นของวัน) */
/** @param {Asset} asset */
function crPriceHtml(asset) {
    if (isCashAsset(asset)) return '';
    const pc = priceCache[asset.name] || /** @type {PriceEntry} */ ({});
    const e = pc.ext && pc.ext.price > 0 && Number.isFinite(pc.ext.changePercent) ? pc.ext : null;
    const price = e ? e.price : getPrice(asset.name);
    const pct = e ? e.changePercent : pc.changePercent;
    const label = e ? (e.session === 'pre' ? 'ก่อนเปิด' : 'หลังปิด') : isFundAsset(asset) ? 'NAV' : pc.marketState === 'REGULAR' ? 'วันนี้' : 'ปิดล่าสุด';
    const pxText = price > 0 ? fmtPx(price, asset) : (pc.error ? 'ไม่พบ' : '…');
    const chg = Number.isFinite(pct) ? `<small class="cr-pchg ${pct >= 0 ? 'gain' : 'loss'}"><span>${label}</span>${pct >= 0 ? '+' : ''}${fmt(pct, 2)}%</small>` : '';
    return `<b>${pxText}</b>${chg}`;
}
/** @param {Asset} asset */
function timeLineHtml(asset) {
    return extLineHtml(asset) || dayLineHtml(asset);
}

/* เปลี่ยนแปลงของวัน (ราคาปกติ): ตลาดเปิดอยู่ = วันนี้ · ปิดแล้ว = วันทำการล่าสุด
 * พอร์ตกองทุน = NAV ล่าสุดเทียบวันก่อน */
/** @param {Asset} asset */
function dayLineHtml(asset) {
    if (isThbCash(asset)) return `<small class="cr-ext cr-day" title="เงินสดบาท · มูลค่าคิดเป็น USD ตามเรต ${fxRateNow().toFixed(2)}"><span>฿${fmt(asset.shares || 0, 2)}</span></small>`;
    if (isCashAsset(asset)) return '';
    const pc = priceCache[asset.name];
    const pct = pc?.changePercent;
    if (!Number.isFinite(pct)) return '';
    const up = pct >= 0;
    const value = asset.value || 0;
    const amt = value > 0 ? value - value / (1 + pct / 100) : 0;
    const open = pc.marketState === 'REGULAR';
    const fundA = isFundAsset(asset);
    const label = fundA ? 'NAV' : open ? 'วันนี้' : 'ปิดล่าสุด';
    const title = fundA ? `NAV ล่าสุด${pc.navDate ? ` (${pc.navDate})` : ''} เทียบวันก่อน` : open ? 'เปลี่ยนแปลงวันนี้ (ตลาดเปิดอยู่)' : 'เปลี่ยนแปลงของวันทำการล่าสุด';
    const px = getPrice(asset.name);
    const pxText = px > 0 ? `${fmtPx(px, asset)} ` : '';
    return `<small class="cr-ext cr-day ${up ? 'gain' : 'loss'}" title="${title}"><span>${label}</span> ${pxText}<i class="cr-chg">${up ? '+' : ''}${fmt(pct, 2)}%</i>${amt ? `<em class="cr-amt"> (${up ? '+' : '−'}${fmtUsd(Math.abs(amt))})</em>` : ''}</small>`;
}
/** @param {Asset} asset */
function crProfitMain(asset, cost, profit, profitPct) {
    const up = profit >= 0;
    return cost > 0 && !isCashAsset(asset)
        ? `<b class="cr-plpill ${up ? 'gain' : 'loss'}">${up ? '+' : '−'}${fmtPct(Math.abs(profitPct))}</b>
           <small class="${up ? 'gain' : 'loss'}">(${up ? '+' : '−'}${fmtUsd(Math.abs(profit))})</small>`
        : `<b class="muted">—</b><small class="muted">${isCashAsset(asset) ? 'เงินสด' : 'ยังไม่ใส่ทุน'}</small>`;
}

/* คะแนนหุ้น 1–10 ชุดเดียวกับหน้าวิเคราะห์หุ้น (อ่านจากที่หน้า Watchlist คำนวณเก็บไว้) · วางข้างชื่อหุ้น */
let _wlSigCache = { at: 0, map: {} };
function wlSignals() {
    if (Date.now() - _wlSigCache.at > 30000) {
        try { _wlSigCache = { at: Date.now(), map: JSON.parse(localStorage.getItem('wlSignals:v1') || '{}') || {} }; }
        catch { _wlSigCache = { at: Date.now(), map: {} }; }
    }
    return _wlSigCache.map;
}
/** @param {Asset} asset */
function scoreChipHtml(asset) {
    if (isCashAsset(asset) || !asset?.name) return '';
    const name = String(asset.name).toUpperCase();
    const id = name.endsWith('.BK') ? `${name.slice(0, -3)}::TH` : `${name}::US`;
    const sig = wlSignals()[id] || wlSignals()[`${name}::TH`];
    if (!sig || typeof sig.score !== 'number') return '';
    return `<em class="cr-score sc-${sig.scoreTone || 'mid'}" title="คะแนนหุ้น ${sig.score.toFixed(1)}/10">${sig.score.toFixed(1)}</em>`;
}

function appendAssetCard(list, payload) {
    const { index, asset, curPct, ideal, action, cost, profit, profitPct, tradeSignal } = payload;
    const profitFmt = cost > 0 ? formatProfit(profit, profitPct) : { text: '—', cls: '' };
    const row = document.createElement('div');
    const open = openRows.has(asset.name);
    row.className = 'asset-card compact' + (open ? ' open' : '');
    row.dataset.index = index;
    row.dataset.name = asset.name;
    paintBucket(row, asset);
    const profitHtml = crProfitHtml(asset, cost, profit, profitPct);
    const act = `<span class="cr-acts">${rowActsHtml(asset, action, tradeSignal)}</span>`;
    row.innerHTML = `
        <div class="cr-swipe-wrap">
        <span class="row-actions">
            <button type="button" class="ra-trade" onclick="openAssetSheet(${index}, 'trade')" aria-label="${isCashAsset(asset) ? 'เติม/ถอน' : 'ซื้อ/ขาย'} ${asset.name}">${isCashAsset(asset) ? '±' : '⇅'}<small>${isCashAsset(asset) ? 'เติม/ถอน' : 'ซื้อขาย'}</small></button>
            <button type="button" class="ra-gear" onclick="openAssetSheet(${index})" aria-label="ตั้งค่า ${asset.name}">⚙<small>ตั้งค่า</small></button>
            ${portfolioIndex.list.length > 1 && !asset._combo ? `<button type="button" class="ra-move" onclick="openMoveSheet(${index})" aria-label="ย้าย ${asset.name} ไปพอร์ตอื่น">⇄<small>ย้าย</small></button>` : ''}
            ${asset._combo ? '' : `<button type="button" class="ra-del" onclick="deleteAsset(${index})" aria-label="ลบ ${asset.name}">✕<small>ลบ</small></button>`}
        </span>
        <div class="cr-row" onclick="toggleRow('${asset.name}', event)" role="button" tabindex="0" aria-expanded="${open}">
            ${(() => { const aid = analysisIdOf(asset); return aid
                ? `<div class="asset-badge can-open" role="link" tabindex="0" title="ดูวิเคราะห์ ${asset.name}" aria-label="ดูวิเคราะห์ ${asset.name}" onclick="openStockAnalysis(event, '${aid}')" onkeydown="if(event.key==='Enter'){openStockAnalysis(event, '${aid}')}">`
                : '<div class="asset-badge">'; })()}${asset.name.slice(0, 4)}${logoImg(asset)}${scoreChipHtml(asset)}</div>
            <div class="cr-name">
                <b>${asset.name}</b>
                <small class="cr-pct">${crPctHtml(asset, curPct)}</small>
                <span class="cr-time">${timeLineHtml(asset)}</span>
                ${act}
            </div>
            <div class="cr-alloc">${crAllocHtml(asset, curPct)}</div>
            <div class="cr-price">${crPriceHtml(asset)}</div>
            <div class="cr-value">${crValueHtml(asset)}</div>
            <div class="cr-profit">${profitHtml}</div>
        </div>
        </div>
        <div class="cr-detail">
        <div class="asset-header">
            <span class="drag-handle" aria-label="สลับลำดับ ${asset.name}">≡</span>
            <div class="asset-badge">${asset.name.slice(0, 4)}</div>
            <div class="asset-name-wrap">
                <div class="asset-name">${asset.name}</div>
                <div class="asset-shares">${formatSharesLabel(asset)}</div>
            </div>
            ${renderFvHeaderHtml(asset.name, asset)}
        </div>
        ${renderAssetGrid(index, asset, curPct, ideal, profitFmt, cost, profit, profitPct, tradeSignal, action)}
        </div>`;
    list.appendChild(row);
}

/* โลโก้หุ้นจาก Financial Modeling Prep — โหลดไม่ได้ก็ลบรูปทิ้ง เหลือกล่องชื่อย่อเดิม */
/* ไอคอนราคานอกเวลา (ไม่มีสี) · แบบเดียวกับหน้า Watchlist */
function extIco(session) {
    const pre = session === 'pre';
    const d = pre ? '<path d="M17 18a5 5 0 0 0-10 0"/><path d="M12 2v5M4.2 10.2l1.4 1.4M1 18h2M21 18h2M18.4 11.6l1.4-1.4M23 22H1M8 6l4-4 4 4"/>' : '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>';
    return `<svg class="ext-ico" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="${pre ? 'ก่อนเปิด' : 'หลังปิด'}"><title>${pre ? 'ก่อนตลาดเปิด' : 'หลังตลาดปิด'}</title>${d}</svg>`;
}


/* โลโก้เงินสด: เหรียญนูนเงา ๆ · ฿ ทอง · $ เขียว · รวม = เหรียญ 2 ใบซ้อนกัน */
function cashCoinSvg(kind) {
    const coin = (id, cx, cy, r, c1, c2, c3, sym, fs) => `
        <g filter="url(#cs-${id})">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#cg-${id})" stroke="${c3}" stroke-width="1.2"/>
            <circle cx="${cx}" cy="${cy}" r="${r - 2.6}" fill="none" stroke="${c3}" stroke-width=".9" stroke-dasharray="1.2 1.3" opacity=".7"/>
            <path d="M${cx - r * .62} ${cy - r * .35} A${r * .72} ${r * .72} 0 0 1 ${cx + r * .2} ${cy - r * .7}" stroke="#fff" stroke-width="1.6" stroke-linecap="round" fill="none" opacity=".55"/>
            <text x="${cx}" y="${cy + fs * .36}" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-weight="900" font-size="${fs}" fill="${c3}" opacity=".35" transform="translate(.6 .8)">${sym}</text>
            <text x="${cx}" y="${cy + fs * .36}" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-weight="900" font-size="${fs}" fill="#fffdf5">${sym}</text>
        </g>`;
    const grad = (id, c1, c2) => `<radialGradient id="cg-${id}" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></radialGradient>
        <filter id="cs-${id}" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.2" stdDeviation="1.2" flood-opacity=".45"/></filter>`;
    const uid = Math.random().toString(36).slice(2, 7);
    const G = { thb: ['#fde68a', '#d97706', '#92400e'], usd: ['#86efac', '#16a34a', '#14532d'] };
    const bg = `<radialGradient id="cb-${uid}" cx="40%" cy="30%" r="80%"><stop offset="0" stop-color="#334155"/><stop offset="1" stop-color="#0f172a"/></radialGradient>`;
    let defs = bg, body = '';
    if (kind === 'combo') {
        defs += grad('t' + uid, ...G.thb.slice(0, 2)) + grad('u' + uid, ...G.usd.slice(0, 2));
        body = coin('t' + uid, 14, 24.5, 10, ...G.thb, '฿', 12) + coin('u' + uid, 26, 15.5, 10, ...G.usd, '$', 12.5);
    } else {
        const c = G[kind];
        defs += grad(kind + uid, c[0], c[1]);
        body = coin(kind + uid, 20, 20, 14, ...c, kind === 'thb' ? '฿' : '$', 17);
    }
    return `<svg viewBox="0 0 40 40" width="100%" height="100%"><defs>${defs}</defs><circle cx="20" cy="20" r="20" fill="url(#cb-${uid})"/>${body}</svg>`;
}

/** หุ้นตัวนี้ในหน้าวิเคราะห์ (SYMBOL::US / SYMBOL::TH) · เงินสด/กองทุน = ไม่มี
 * @param {Asset} asset @returns {string} */
function analysisIdOf(asset) {
    if (asset._combo || isCashAsset(asset) || isFundAsset(asset)) return '';
    const s = String(asset.name || '').toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
    if (!s) return '';
    return /\.BK$/.test(s) ? `${s.replace(/\.BK$/, '')}::TH` : `${s}::US`;
}
/** กดโลโก้/ตัวย่อ → หน้าวิเคราะห์หุ้น (ไม่เปิด/ปิดแถว) @param {Event} e @param {string} id */
function openStockAnalysis(e, id) {
    e.stopPropagation();
    e.preventDefault();
    try {
        const top = /** @type {any} */ (window.top);
        if (top && typeof top.__investpuiOpen === 'function') { top.__investpuiOpen(id); return; }
        top.location.href = '/?open=' + encodeURIComponent(id);
    } catch { location.href = '/?open=' + encodeURIComponent(id); }
}
/** @param {Asset} asset */
function logoImg(asset) {
    // เงินสด: โลโก้สกุลเงิน ($ ดอลลาร์ · ฿ บาท)
    if (asset._combo) return `<span class="cash-logo svg" aria-hidden="true">${cashCoinSvg('combo')}</span>`;
    if (isCashAsset(asset)) {
        const thb = String(asset.name).toUpperCase() === 'THB';
        return `<span class="cash-logo svg" aria-hidden="true">${cashCoinSvg(thb ? 'thb' : 'usd')}</span>`;
    }
    if (isFundAsset(asset)) return '';
    const raw = String(asset.name || '').toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
    // DR ไทย (NVDA01.BK) → โลโก้หุ้นแม่
    const sym = (/^([A-Z]{1,8})\d{2}(\.BK)?$/.exec(raw) || [])[1] || raw;
    if (!sym) return '';
    const ok = logoSeenSet().has(sym) ? ' ok' : '';
    const lt = logoLightMap()[sym] === 1 ? ' is-light' : '';
    return `<img class="asset-logo${ok}${lt}" src="/api/logo/${encodeURIComponent(sym)}" alt="" loading="lazy" referrerpolicy="no-referrer" onload="this.classList.add('ok');logoMarkSeen('${sym}');logoCheckLight(this,'${sym}')" onerror="this.remove()">`;
}
/* จำโลโก้ที่เคยโหลดแล้ว (ใช้ร่วมกับหน้าวิเคราะห์) → ครั้งต่อไปโชว์ทันที ไม่เห็นวงส้มแวบ */
let _logoSeen = null;
function logoSeenSet() {
    if (!_logoSeen) { try { _logoSeen = new Set(JSON.parse(localStorage.getItem('logoSeen2') || '[]')); } catch { _logoSeen = new Set(); } }
    return _logoSeen;
}
/* โลโก้สีขาวพื้นใส (MRVL, OKTA) บนวงขาวมองไม่เห็น → ตรวจครั้งเดียวแล้วใช้พื้นเข้ม (สูตร/ที่จำเดียวกับหน้าวิเคราะห์) */
let _logoLight = null;
function logoLightMap() {
    if (!_logoLight) { try { _logoLight = JSON.parse(localStorage.getItem('logoLight1') || '{}') || {}; } catch { _logoLight = {}; } }
    return _logoLight;
}
function logoCheckLight(img, sym) {
    const m = logoLightMap();
    let v = m[sym];
    if (v == null) {
        v = 0;
        try {
            const n = 24, c = document.createElement('canvas'); c.width = n; c.height = n;
            const x = c.getContext('2d', { willReadFrequently: true });
            x.drawImage(img, 0, 0, n, n);
            const d = x.getImageData(0, 0, n, n).data;
            let op = 0, lum = 0;
            for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40) { op++; lum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; }
            v = op > 0 && op / (n * n) < 0.85 && lum / op > 0.86 ? 1 : 0;
        } catch { /* ignore */ }
        m[sym] = v;
        try { localStorage.setItem('logoLight1', JSON.stringify(m)); } catch { /* ignore */ }
    }
    img.classList.toggle('is-light', v === 1);
}
function logoMarkSeen(sym) {
    const s = logoSeenSet();
    if (s.has(sym)) return;
    s.add(sym);
    try { localStorage.setItem('logoSeen2', JSON.stringify([...s].slice(-400))); } catch { /* ignore */ }
}

/* แถวกระชับ: แตะเพื่อเปิดรายละเอียด (จำว่าตัวไหนเปิดอยู่ระหว่างคำนวณใหม่) */
const openRows = new Set();
function toggleRow(name, e) {
    if (e && e.target.closest && e.target.closest('.drag-handle')) return;
    if (openRows.has(name)) openRows.delete(name); else openRows.add(name);
    const card = document.querySelector(`.asset-card[data-name="${CSS.escape(name)}"]`);
    if (card) {
        card.classList.toggle('open', openRows.has(name));
        card.querySelector('.cr-row')?.setAttribute('aria-expanded', String(openRows.has(name)));
    }
}

/* เรียงรายการ: manual = ลำดับที่ลากจัดเอง (ค่าเริ่มต้น) */
const SORT_MODES = ['manual', 'value', 'profitPct', 'profit', 'cost'];
let sortMode = (() => { try { const v = localStorage.getItem('rbSort'); return SORT_MODES.includes(v) ? v : 'manual'; } catch { return 'manual'; } })();
let sortDesc = (() => { try { return localStorage.getItem('rbSortDir') !== 'asc'; } catch { return true; } })();

function setSortMode(mode) {
    if (!SORT_MODES.includes(mode)) return;
    sortMode = mode;
    try { localStorage.setItem('rbSort', mode); } catch { /* ignore */ }
    renderAndCalculate();
}

function toggleSortDir() {
    sortDesc = !sortDesc;
    try { localStorage.setItem('rbSortDir', sortDesc ? 'desc' : 'asc'); } catch { /* ignore */ }
    renderAndCalculate();
}

/* เงินสดอยู่ล่างสุดเสมอ (ทุกโหมดเรียง) */
function sortItems(items) {
    const sorted = sortItemsRaw(items);
    return [...sorted.filter(i => !isCashAsset(i.asset)), ...sorted.filter(i => isCashAsset(i.asset))];
}
function sortItemsRaw(items) {
    if (sortMode === 'manual') return items;
    const key = item => {
        if (sortMode === 'value') return item.asset.value || 0;
        if (sortMode === 'cost') return item.cost || 0;
        if (!(item.cost > 0)) return null; // ไม่มีต้นทุน/เงินสด ไปท้ายสุด
        return sortMode === 'profit' ? item.profit : item.profitPct;
    };
    return [...items].sort((a, b) => {
        const ka = key(a), kb = key(b);
        if (ka == null && kb == null) return 0;
        if (ka == null) return 1;
        if (kb == null) return -1;
        return sortDesc ? kb - ka : ka - kb;
    });
}

function updateSortBar(count) {
    const sel = document.getElementById('sort-select');
    if (sel) sel.value = sortMode;
    const dir = document.getElementById('sort-dir');
    if (dir) { dir.textContent = sortDesc ? '↓' : '↑'; dir.hidden = sortMode === 'manual'; }
    const c = document.getElementById('sort-count');
    if (c) c.textContent = `${count} สินทรัพย์`;
}

function renderAndCalculate() {
    const list = document.getElementById('assets-list');
    list.innerHTML = '';
    list.classList.toggle('sorted', sortMode !== 'manual');

    syncAssetValues();
    const { totalValue, totalTarget, assets: rawAssets } = computePortfolio();
    const assets = mergeCashRows(rawAssets);
    updateSummary(totalValue, totalTarget);

    const visible = sortItems(assets.filter(({ asset }) => isVisibleAsset(asset)));
    updateSortBar(visible.length);

    if (visible.length === 0) {
        list.innerHTML = `<div class="empty-state">ยังไม่มีสินทรัพย์<br>กดปุ่มด้านล่างเพื่อเพิ่ม</div>`;
        return;
    }

    visible.forEach(item => appendAssetCard(list, item));
    revealOnce(list, 'rows');
}

/* เปิดหน้าครั้งแรก: รอราคาครบก่อนค่อยเฟดขึ้นครั้งเดียว (กันกระพริบ 2 รอบ / ตัวเลขกระโดด) */
const __revealT0 = Date.now();
function pricesReady() {
    try { return computeProfitSummary().pending === 0; } catch { return true; }
}
function revealOnce(el, key) {
    if (!el || (window.__revealed ||= {})[key]) return;
    if (pricesReady() || Date.now() - __revealT0 > 5000) {
        window.__revealed[key] = true;
        el.classList.remove('reveal-wait');
        el.classList.add('reveal-in');
        setTimeout(() => el.classList.remove('reveal-in'), 2400);
    } else {
        el.classList.add('reveal-wait');
        clearTimeout(el.__revealTimer);
        el.__revealTimer = setTimeout(() => revealOnce(el, key), 5200 - (Date.now() - __revealT0));
    }
}

function updateAsset(index, field, val) {
    const trimmed = String(val).trim();
    if (trimmed === '' || trimmed === '.' || trimmed === '-') return;
    const num = parseFloat(trimmed);
    if (isNaN(num)) return;
    myPortfolio[index][field] = num;
    // เป้าเงินสดใช้ร่วมกัน (USD + THB): เก็บไว้ที่แถวที่แก้ แถวเงินสดอื่นเป็น 0
    if (field === 'target' && isCashAsset(myPortfolio[index])) {
        myPortfolio.forEach((a, i) => { if (i !== index && isCashAsset(a)) a.target = 0; });
    }
    syncAssetValues();
    scheduleRecalculate();
    schedulePersistPortfolio();
}

function deleteAssetFromSheet(index) {
    if (!confirm(`ลบ ${myPortfolio[index].name} ออกจากพอร์ต?`)) return;
    const name = myPortfolio[index].name;
    closeAssetSheet();
    markAssetDeleted(name);
    myPortfolio.splice(index, 1);
    persistPortfolio();
    flushCloudSave();
    renderAndCalculate();
}

function deleteAsset(index) {
    if (confirm(`ลบ ${myPortfolio[index].name} ออกจากพอร์ต?`)) {
        const name = myPortfolio[index].name;
        if (assetSheetIndex === index) closeAssetSheet();
        markAssetDeleted(name);
        myPortfolio.splice(index, 1);
        persistPortfolio();
        flushCloudSave();
        renderAndCalculate();
    }
}

function openAddSheet() {
    document.getElementById('add-overlay').classList.add('open');
    document.getElementById('new-asset-name').value = '';
    setTimeout(() => document.getElementById('new-asset-name').focus(), 100);
}

function closeAddSheet(e) {
    if (e && e.target !== document.getElementById('add-overlay')) return;
    document.getElementById('add-overlay').classList.remove('open');
}

function addAsset() {
    let name = document.getElementById('new-asset-name').value.trim().toUpperCase();
    // ไม่มีแท็บกลุ่มแล้ว: USD/CASH → กลุ่มเงินสด, อื่น ๆ → เดาจากชื่อ
    const group = /^(USD|THB|CASH)$/.test(name) ? getCashGroupId() : inferGroup(name, inferKind(name, null));
    if (isCashGroup(group)) {
        if (!name) name = CASH_NAME;
    } else if (!name) {
        return;
    }
    const kind = isCashGroup(group) ? 'cash' : (IS_FUND_PF || (!US_TICKER.test(name) && !/\.BK$/.test(name))) ? 'fund' : (getGroupMeta(group)?.kind || inferKind(name, group));
    unmarkAssetDeleted(name);
    myPortfolio.push({
        name, kind, group,
        shares: 0, avgCost: kind === 'cash' ? 1 : 0, target: 0,
        peakValue: 0, tiersDone: [false, false, false]
    });
    sortPortfolioByGroup();
    closeAddSheet();
    persistPortfolio();
    renderAndCalculate();
    fetchPrices();
}

document.getElementById('new-asset-name').addEventListener('keydown', e => {
    if (e.key === 'Enter') addAsset();
});

/* พอร์ตกองทุน: พิมพ์แล้วแนะนำรหัสกองทุน (ค้นจากรหัส/ชื่อ) */
let fundSearchTimer = null;
document.getElementById('new-asset-name').addEventListener('input', e => {
    clearTimeout(fundSearchTimer);
    const q = /** @type {HTMLInputElement} */ (e.target).value.trim();
    const box = document.getElementById('fund-suggest');
    if (!box) return;
    // พอร์ตหุ้น: ค้นกองทุนเมื่อพิมพ์ไม่เหมือนตัวย่อหุ้น (เช่น K-USA, SCBS&P500) → ผสมกองทุนไทยในพอร์ตเดียวกันได้
    const stockLike = !IS_FUND_PF && (US_TICKER.test(q.toUpperCase()) || /\.BK$/i.test(q) || /^(USD|THB|CASH)$/i.test(q));
    if (q.length < 2 || stockLike) { box.innerHTML = ''; return; }
    fundSearchTimer = setTimeout(async () => {
        try {
            const res = await fetch(`/api/fund?q=${encodeURIComponent(q)}`);
            const { funds } = res.ok ? await res.json() : { funds: [] };
            if (document.getElementById('new-asset-name').value.trim() !== q) return;
            box.innerHTML = (funds || []).map(f => `<button type="button" class="fund-opt" data-code="${escapePfHtml(f.code)}"><b>${escapePfHtml(f.code)}</b><small>${escapePfHtml(f.name)}</small></button>`).join('')
                || (IS_FUND_PF ? '<p class="fund-none">ไม่พบกองทุน</p>' : '');
        } catch { box.innerHTML = ''; }
    }, 300);
});
document.getElementById('fund-suggest')?.addEventListener('click', e => {
    const b = /** @type {Element} */ (e.target).closest('.fund-opt');
    if (!b) return;
    document.getElementById('new-asset-name').value = b.dataset.code;
    document.getElementById('fund-suggest').innerHTML = '';
    addAsset();
});
//#endregion 07-assets-ui.js

//#region 08-gestures.js
/* หน้าปรับพอร์ต · ลากเรียง · ท่าทางนิ้วบนแถว · ลากกลุ่ม · ปุ่มติดตั้งแอป
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */

/* Drag to reorder (≡ handle — long-press or drag vertically) */
let drag = null;
const DRAG_PRESS_MS = 280;
const DRAG_MOVE_PX = 8;

function getPoint(e) {
    return e.touches ? e.touches[0] : e;
}

function activateDrag(point) {
    if (!drag || drag.active) return;
    const { card, list } = drag;
    const rect = card.getBoundingClientRect();

    drag.active = true;
    drag.placeholder = document.createElement('div');
    drag.placeholder.className = 'drag-placeholder';
    drag.placeholder.style.height = rect.height + 'px';
    list.insertBefore(drag.placeholder, card);

    card.classList.add('drag-float');
    card.style.width = rect.width + 'px';
    card.style.left = rect.left + 'px';
    card.style.top = (point.clientY - drag.offsetY) + 'px';

    list.classList.add('drag-active');
    document.body.classList.add('drag-active');
    if (navigator.vibrate) navigator.vibrate(15);
}

function movePlaceholder(clientY) {
    const cards = [...drag.list.querySelectorAll('.asset-card')];
    for (const card of cards) {
        if (card === drag.card) continue;
        const rect = card.getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) {
            drag.list.insertBefore(drag.placeholder, card);
            return;
        }
    }
    drag.list.appendChild(drag.placeholder);
}

function finishDrag() {
    if (!drag.active) return;
    const { card, list, placeholder } = drag;
    list.insertBefore(card, placeholder);
    placeholder.remove();

    card.classList.remove('drag-float');
    card.removeAttribute('style');
    list.classList.remove('drag-active');
    document.body.classList.remove('drag-active');

    const cards = [...list.querySelectorAll('.asset-card')];
    const reordered = cards.map(c => myPortfolio[parseInt(c.dataset.index)]);
    const rebuilt = [];
    groupIds().forEach(g => {
        if (g === activeTab) rebuilt.push(...reordered);
        else rebuilt.push(...myPortfolio.filter(a => getAssetGroup(a) === g));
    });
    myPortfolio = rebuilt;
    persistPortfolio();
    flushCloudSave();
    renderAndCalculate();
}

function onDragStart(e) {
    if (drag) return;
    const handle = e.target.closest('.drag-handle');
    if (!handle) return;

    const card = handle.closest('.asset-card');
    if (!card) return;

    const point = getPoint(e);
    if (e.type === 'mousedown') e.preventDefault();

    drag = {
        card,
        list: card.parentElement,
        startX: point.clientX,
        startY: point.clientY,
        offsetY: point.clientY - card.getBoundingClientRect().top,
        timer: setTimeout(() => {
            if (drag && !drag.active) activateDrag({ clientX: drag.startX, clientY: drag.startY });
        }, DRAG_PRESS_MS),
        active: false
    };
}

function onDragMove(e) {
    if (!drag) return;
    const point = getPoint(e);

    if (!drag.active) {
        const dy = Math.abs(point.clientY - drag.startY);
        const dx = Math.abs(point.clientX - drag.startX);
        if (dy >= DRAG_MOVE_PX && dy > dx) {
            clearTimeout(drag.timer);
            activateDrag(point);
        }
        return;
    }

    e.preventDefault();
    drag.card.style.top = (point.clientY - drag.offsetY) + 'px';
    movePlaceholder(point.clientY);
}

function onDragEnd() {
    if (!drag) return;
    clearTimeout(drag.timer);
    if (drag.active) finishDrag();
    drag = null;
}

/* ปัดซ้าย = ตั้งค่า/ลบ · กดค้างแล้วลาก = จัดเรียง (เหมือนหน้า Watchlist) */
const RG_PRESS_MS = 380;
const RG_SLOP = 10;
function attachRowGestures(list, o) {
    let st = null;
    let openRow = null;
    let suppress = false;
    const isRow = (el) => !!el && el instanceof HTMLElement && el.matches(o.row) && el.parentElement === list;
    const rowOf = (t) => {
        const el = t?.closest?.(o.row) ?? null;
        return isRow(el) ? el : null;
    };
    const setX = (row, x, anim) => {
        const s = o.swipeEl(row);
        if (!s)
            return;
        s.style.transition = anim ? "transform .2s ease" : "none";
        s.style.transform = x ? `translateX(${x}px)` : "";
    };
    const close = () => {
        if (!openRow)
            return;
        setX(openRow, 0, true);
        openRow.classList.remove("swiped");
        openRow = null;
    };
    const start = (target, x, y) => {
        const row = rowOf(target);
        if (!row)
            return;
        suppress = false;
        // แตะปุ่มด้านหลังที่เปิดอยู่ → ปล่อยให้คลิกทำงานตามปกติ
        if (openRow === row && target.closest?.(".row-actions"))
            return;
        if (openRow && openRow !== row) {
            close();
            suppress = true;
        }
        const s = { row, x, y, mode: "idle", dx: 0, base: openRow === row ? -o.actionsWidth(row) : 0, timer: null, pending: null };
        st = s;
        if (o.canDrag()) {
            s.timer = window.setTimeout(() => {
                if (st !== s || s.mode !== "idle")
                    return;
                s.mode = "drag";
                suppress = true;
                if (openRow) {
                    setX(openRow, 0, true);
                    openRow.classList.remove("swiped");
                    openRow = null;
                }
                row.classList.add("dragging");
                navigator.vibrate?.(12);
            }, RG_PRESS_MS);
        }
    };
    /** คืนค่า true ถ้าควรกันการเลื่อนหน้า */
    const move = (x, y) => {
        const s = st;
        if (!s)
            return false;
        const dx = x - s.x, dy = y - s.y;
        if (s.mode === "idle") {
            if (Math.abs(dx) > RG_SLOP && Math.abs(dx) > Math.abs(dy) * 1.2) {
                s.mode = "swipe";
                suppress = true;
            }
            else if (Math.abs(dy) > RG_SLOP || Math.abs(dx) > RG_SLOP)
                s.mode = "scroll";
            if (s.mode !== "idle" && s.timer) {
                clearTimeout(s.timer);
                s.timer = null;
            }
        }
        if (s.mode === "swipe") {
            const w = o.actionsWidth(s.row);
            s.dx = Math.max(-w - 24, Math.min(0, s.base + dx));
            setX(s.row, s.dx, false);
            return true;
        }
        if (s.mode === "drag") {
            const row = s.row;
            if (s.pending) {
                const done = s.pending.dir === "down" ? row.previousElementSibling === s.pending.el : row.nextElementSibling === s.pending.el;
                if (done)
                    s.pending = null;
            }
            let off = y - s.y;
            if (!s.pending) {
                const next = row.nextElementSibling, prev = row.previousElementSibling;
                if (isRow(next) && off > next.offsetHeight / 2) {
                    s.y += next.offsetHeight;
                    off -= next.offsetHeight;
                    s.pending = { el: next, dir: "down" };
                    o.onCross(row, next, "down");
                }
                else if (isRow(prev) && off < -prev.offsetHeight / 2) {
                    s.y -= prev.offsetHeight;
                    off += prev.offsetHeight;
                    s.pending = { el: prev, dir: "up" };
                    o.onCross(row, prev, "up");
                }
            }
            row.style.transform = `translateY(${off}px)`;
            return true;
        }
        return false;
    };
    const end = () => {
        const s = st;
        st = null;
        if (!s)
            return;
        if (s.timer)
            clearTimeout(s.timer);
        if (s.mode === "swipe") {
            const w = o.actionsWidth(s.row);
            const open = s.dx < -w / 2;
            setX(s.row, open ? -w : 0, true);
            if (open) {
                openRow = s.row;
                s.row.classList.add("swiped");
            }
            else {
                s.row.classList.remove("swiped");
                if (openRow === s.row)
                    openRow = null;
            }
        }
        else if (s.mode === "drag") {
            s.row.classList.remove("dragging");
            s.row.style.transform = "";
            o.onDrop?.(s.row);
        }
    };
    const onTouchStart = (e) => { if (e.touches.length === 1)
        start(e.target, e.touches[0].clientX, e.touches[0].clientY); };
    const onTouchMove = (e) => { if (st && e.touches.length === 1 && move(e.touches[0].clientX, e.touches[0].clientY) && e.cancelable)
        e.preventDefault(); };
    const onMouseDown = (e) => { if (e.button === 0)
        start(e.target, e.clientX, e.clientY); };
    const onMouseMove = (e) => { if (st && move(e.clientX, e.clientY))
        e.preventDefault(); };
    const onClickCapture = (e) => {
        const row = rowOf(e.target);
        if (suppress) {
            suppress = false;
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        if (openRow && !(row === openRow && e.target.closest?.(".row-actions"))) {
            close();
            e.preventDefault();
            e.stopPropagation();
        }
    };
    const onContext = (e) => { if (rowOf(e.target))
        e.preventDefault(); };
    const onDocDown = (e) => { if (openRow && !openRow.contains(e.target))
        close(); };
    list.addEventListener("touchstart", onTouchStart, { passive: true });
    list.addEventListener("touchmove", onTouchMove, { passive: false });
    list.addEventListener("touchend", end);
    list.addEventListener("touchcancel", end);
    list.addEventListener("mousedown", onMouseDown);
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", end);
    list.addEventListener("click", onClickCapture, true);
    list.addEventListener("contextmenu", onContext);
    document.addEventListener("touchstart", onDocDown, { passive: true });
    document.addEventListener("mousedown", onDocDown);
    return () => {
        list.removeEventListener("touchstart", onTouchStart);
        list.removeEventListener("touchmove", onTouchMove);
        list.removeEventListener("touchend", end);
        list.removeEventListener("touchcancel", end);
        list.removeEventListener("mousedown", onMouseDown);
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", end);
        list.removeEventListener("click", onClickCapture, true);
        list.removeEventListener("contextmenu", onContext);
        document.removeEventListener("touchstart", onDocDown);
        document.removeEventListener("mousedown", onDocDown);
    };
}

function persistOrderFromDom(list) {
    const reordered = [...list.querySelectorAll('.asset-card')].map(c => myPortfolio[parseInt(c.dataset.index)]).filter(Boolean);
    if (reordered.length !== myPortfolio.length) return;
    myPortfolio = reordered;
    persistPortfolio();
    flushCloudSave();
    renderAndCalculate();
}

(function initRowGestures() {
    const list = document.getElementById('assets-list');
    attachRowGestures(list, {
        row: '.asset-card',
        swipeEl: card => card.querySelector('.cr-row'),
        actionsWidth: card => card.querySelector('.row-actions')?.offsetWidth || 148,
        canDrag: () => sortMode === 'manual' && list.querySelectorAll('.asset-card').length > 1,
        onCross: (card, neighbor, dir) => {
            if (dir === 'down') list.insertBefore(neighbor, card);
            else list.insertBefore(card, neighbor);
        },
        onDrop: () => persistOrderFromDom(list)
    });
})();

(function initDragSort() {
    const list = document.getElementById('assets-list');
    list.addEventListener('touchstart', onDragStart, { passive: false });
    list.addEventListener('mousedown', onDragStart);
    document.addEventListener('touchmove', onDragMove, { passive: false });
    document.addEventListener('mousemove', onDragMove);
    document.addEventListener('touchend', onDragEnd);
    document.addEventListener('touchcancel', onDragEnd);
    document.addEventListener('mouseup', onDragEnd);
    list.addEventListener('contextmenu', e => {
        if (/** @type {Element} */ (e.target).closest('.drag-handle')) e.preventDefault();
    });
})();

/* Drag to reorder groups (≡ in settings) */
let groupDrag = null;

function activateGroupDrag(point) {
    if (!groupDrag || groupDrag.active) return;
    const { card, list } = groupDrag;
    const rect = card.getBoundingClientRect();
    groupDrag.active = true;
    groupDrag.placeholder = document.createElement('div');
    groupDrag.placeholder.className = 'group-drag-placeholder';
    groupDrag.placeholder.style.height = rect.height + 'px';
    list.insertBefore(groupDrag.placeholder, card);
    card.classList.add('drag-float');
    card.style.width = rect.width + 'px';
    card.style.left = rect.left + 'px';
    card.style.top = (point.clientY - groupDrag.offsetY) + 'px';
    list.classList.add('drag-active');
    document.body.classList.add('drag-active');
    if (navigator.vibrate) navigator.vibrate(15);
}

function moveGroupPlaceholder(clientY) {
    const rows = [...groupDrag.list.querySelectorAll('.group-allocation-row')];
    for (const row of rows) {
        if (row === groupDrag.card) continue;
        const rect = row.getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) {
            groupDrag.list.insertBefore(groupDrag.placeholder, row);
            return;
        }
    }
    groupDrag.list.appendChild(groupDrag.placeholder);
}

function finishGroupDrag() {
    if (!groupDrag.active) return;
    const { card, list, placeholder } = groupDrag;
    list.insertBefore(card, placeholder);
    placeholder.remove();
    card.classList.remove('drag-float');
    card.removeAttribute('style');
    list.classList.remove('drag-active');
    document.body.classList.remove('drag-active');
    const rows = [...list.querySelectorAll('.group-allocation-row')];
    portfolioGroups = rows.map(r => getGroupMeta(r.dataset.groupId)).filter(Boolean);
    savePortfolioGroups();
    sortPortfolioByGroup();
    persistPortfolio();
    rebuildTabBar();
    const { totalValue, totalTarget } = computePortfolio();
    updateSummary(totalValue, totalTarget);
    renderAndCalculate();
    flushCloudSave();
}

function onGroupDragStart(e) {
    if (groupDrag || drag) return;
    const handle = e.target.closest('.group-drag-handle');
    if (!handle) return;
    const row = handle.closest('.group-allocation-row');
    const list = document.getElementById('group-allocation-list');
    if (!row || !list) return;
    const point = getPoint(e);
    if (e.type === 'mousedown') e.preventDefault();
    groupDrag = {
        card: row,
        list,
        startX: point.clientX,
        startY: point.clientY,
        offsetY: point.clientY - row.getBoundingClientRect().top,
        timer: setTimeout(() => {
            if (groupDrag && !groupDrag.active) {
                activateGroupDrag({ clientX: groupDrag.startX, clientY: groupDrag.startY });
            }
        }, DRAG_PRESS_MS),
        active: false
    };
}

function onGroupDragMove(e) {
    if (!groupDrag) return;
    const point = getPoint(e);
    if (!groupDrag.active) {
        const dy = Math.abs(point.clientY - groupDrag.startY);
        const dx = Math.abs(point.clientX - groupDrag.startX);
        if (dy >= DRAG_MOVE_PX && dy > dx) {
            clearTimeout(groupDrag.timer);
            activateGroupDrag(point);
        }
        return;
    }
    e.preventDefault();
    groupDrag.card.style.top = (point.clientY - groupDrag.offsetY) + 'px';
    moveGroupPlaceholder(point.clientY);
}

function onGroupDragEnd() {
    if (!groupDrag) return;
    clearTimeout(groupDrag.timer);
    if (groupDrag.active) finishGroupDrag();
    groupDrag = null;
}

(function initGroupDragSort() {
    document.addEventListener('touchstart', onGroupDragStart, { passive: false });
    document.addEventListener('mousedown', onGroupDragStart);
    document.addEventListener('touchmove', onGroupDragMove, { passive: false });
    document.addEventListener('mousemove', onGroupDragMove);
    document.addEventListener('touchend', onGroupDragEnd);
    document.addEventListener('touchcancel', onGroupDragEnd);
    document.addEventListener('mouseup', onGroupDragEnd);
})();

/* PWA */
let deferredPrompt;
const btnInstall = document.getElementById('btn-install');

window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    btnInstall.classList.add('visible');
});

btnInstall.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    btnInstall.classList.remove('visible');
});
//#endregion 08-gestures.js

//#region 09-portfolios.js
/* หน้าปรับพอร์ต · หลายพอร์ต: สลับ/สร้าง/ลบ/ย้ายสินทรัพย์ · เริ่มต้นหน้า (bootstrap)
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */

/* ── จัดการหลายพอร์ต ── */
function escapePfHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function newPortfolioId() {
    let id;
    do {
        id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    } while (portfolioIndex.list.some(p => p.id === id) || portfolioIndex.deleted.includes(id));
    return id;
}

function readPortfolioAssets(id) {
    try {
        const list = JSON.parse(localStorage.getItem(pfStorageKey(id, 'myPortfolio')) || 'null');
        return Array.isArray(list) ? list : null;
    } catch {
        return null;
    }
}

function renderPortfolioSwitcher() {
    const label = document.getElementById('portfolio-current-name');
    if (label) label.textContent = getActivePortfolioName();
    const setName = document.getElementById('set-portfolio-name');
    if (setName) setName.textContent = getActivePortfolioName();
    document.title = `${getActivePortfolioName()} · ReBalance Stock`;
    renderPortfolioDots();
}

/* ── ปัดกล่องสรุป (ซ้าย/ขวา) เพื่อสลับพอร์ต + จุดบอกตำแหน่ง ── */
function renderPortfolioDots() {
    const hero = document.querySelector('.hero');
    if (!hero) return;
    let dots = document.getElementById('pf-dots');
    const list = portfolioIndex.list;
    if (list.length < 2) { dots?.remove(); return; }
    if (!dots) {
        dots = /** @type {any} */ (document.createElement('div'));
        dots.id = 'pf-dots';
        dots.className = 'pf-dots';
        dots.setAttribute('role', 'tablist');
        dots.setAttribute('aria-label', 'สลับพอร์ต');
        hero.appendChild(dots);
    }
    dots.innerHTML = list.map(p => `<button type="button" role="tab" class="${p.id === activePortfolioId ? 'on' : ''}" aria-selected="${p.id === activePortfolioId}" title="${escapePfHtml(p.name)}" aria-label="${escapePfHtml(p.name)}" onclick="switchPortfolio('${p.id}')"></button>`).join('');
}
function neighborPortfolio(dir) {
    const list = portfolioIndex.list;
    const i = list.findIndex(p => p.id === activePortfolioId);
    // วนรอบ: พอร์ตสุดท้ายปัดต่อ → กลับพอร์ตแรก (และกลับกัน)
    if (list.length < 2) return null;
    return list[((i < 0 ? 0 : i) + dir + list.length) % list.length];
}
let heroSwitching = false;
function heroSwitchTo(dir) {
    const target = neighborPortfolio(dir);
    const hero = document.querySelector('.hero');
    if (!target || heroSwitching) { if (hero) { hero.style.transition = 'transform .25s ease'; hero.style.transform = ''; } return false; }
    heroSwitching = true;
    if (hero) {
        hero.style.transition = 'transform .2s ease, opacity .2s ease';
        hero.style.transform = `translateX(${dir > 0 ? -40 : 40}%)`;
        hero.style.opacity = '0';
    }
    showToast(`เปิด ${target.name}`);
    setTimeout(() => switchPortfolio(target.id), 180);
    return true;
}
(function setupHeroSwipe() {
    const hero = document.querySelector('.hero');
    if (!hero) return;
    let st = null;
    hero.addEventListener('pointerdown', e => {
        if (portfolioIndex.list.length < 2 || heroSwitching) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (/** @type {Element} */ (e.target).closest('button, a, input, select')) return;
        st = { x: e.clientX, y: e.clientY, id: e.pointerId, mode: 'idle' };
    });
    hero.addEventListener('pointermove', e => {
        if (!st || e.pointerId !== st.id) return;
        const dx = e.clientX - st.x, dy = e.clientY - st.y;
        if (st.mode === 'idle') {
            if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { st = null; return; }   // เลื่อนหน้าขึ้นลง
            if (Math.abs(dx) > 10) { st.mode = 'drag'; try { hero.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
            else return;
        }
        const edge = !neighborPortfolio(dx < 0 ? 1 : -1);
        hero.style.transition = 'none';
        hero.style.transform = `translateX(${edge ? dx * 0.25 : dx}px)`;
    });
    const end = e => {
        if (!st || e.pointerId !== st.id) return;
        const dx = e.clientX - st.x;
        const dragged = st.mode === 'drag';
        st = null;
        if (!dragged) return;
        if (Math.abs(dx) > 70) heroSwitchTo(dx < 0 ? 1 : -1);
        else { hero.style.transition = 'transform .25s ease'; hero.style.transform = ''; }
    };
    hero.addEventListener('pointerup', end);
    hero.addEventListener('pointercancel', e => { if (st && e.pointerId === st.id) { st = null; hero.style.transition = 'transform .25s ease'; hero.style.transform = ''; } });
    // ทัชแพดบนคอม: ปัดสองนิ้วแนวนอน
    let wheelX = 0, wheelTimer = null;
    hero.addEventListener('wheel', e => {
        if (portfolioIndex.list.length < 2 || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
        e.preventDefault();
        wheelX += e.deltaX;
        clearTimeout(wheelTimer);
        wheelTimer = setTimeout(() => { wheelX = 0; }, 250);
        if (Math.abs(wheelX) > 120) { const dir = wheelX > 0 ? 1 : -1; wheelX = 0; heroSwitchTo(dir); }
    }, { passive: false });
})();

function renderPortfolioList() {
    const wrap = document.getElementById('portfolio-list');
    if (!wrap) return;
    wrap.innerHTML = portfolioIndex.list.map(p => {
        const active = p.id === activePortfolioId;
        const assets = active ? myPortfolio : readPortfolioAssets(p.id);
        const count = assets ? assets.filter(a => a.kind !== 'cash').length : null;
        const meta = count === null ? 'ยังไม่ได้เปิดในเครื่องนี้' : `${count} สินทรัพย์`;
        return `
        <div class="pf-row${active ? ' active' : ''}">
            <button type="button" class="pf-pick" onclick="switchPortfolio('${p.id}')">
                <span class="pf-check">${active ? '✓' : ''}</span>
                <span class="pf-info">
                    <span class="pf-name">${escapePfHtml(p.name)}</span>
                    <span class="pf-meta">${meta}${p.id === PF_MAIN_ID ? ' · พอร์ตหลัก' : ''}${p.cur === 'THB' ? ' · กองทุนรวม (บาท)' : ''}</span>
                </span>
            </button>
            <span class="pf-type-btn" title="ระบบเลือกให้อัตโนมัติจากของในพอร์ต">${{ THB: '🇹🇭 กองทุน', MIX: '🌏 ผสม', USD: '🇺🇸 หุ้น US' }[detectPortfolioCur(p.id, p.cur === 'THB' ? 'THB' : 'USD', true)] || '🇺🇸 หุ้น US'}</span>
            <button type="button" class="pf-icon-btn" title="เปลี่ยนชื่อ" aria-label="เปลี่ยนชื่อ ${escapePfHtml(p.name)}" onclick="renamePortfolio('${p.id}')">✎</button>
            ${p.id === PF_MAIN_ID ? '<span class="pf-icon-spacer"></span>' : `<button type="button" class="pf-icon-btn danger" title="ลบพอร์ต" aria-label="ลบ ${escapePfHtml(p.name)}" onclick="deletePortfolio('${p.id}')">🗑</button>`}
        </div>`;
    }).join('');
}

function openPortfolioSheet() {
    renderPortfolioList();
    document.getElementById('new-portfolio-name').value = '';
    document.getElementById('portfolio-overlay').classList.add('open');
}

function closePortfolioSheet(e) {
    if (e && e.target !== document.getElementById('portfolio-overlay')) return;
    document.getElementById('portfolio-overlay').classList.remove('open');
}

async function waitCloudIdle(timeoutMs = 4000) {
    const start = Date.now();
    while (cloudSaving && Date.now() - start < timeoutMs) {
        await new Promise(r => setTimeout(r, 120));
    }
}

/* บันทึกพอร์ตปัจจุบันให้ครบก่อนออกจากหน้า */
async function flushActivePortfolio() {
    clearTimeout(persistDebounce);
    persistPortfolio();
    await waitCloudIdle();
    await flushCloudSave();
}

async function switchPortfolio(id) {
    if (id === activePortfolioId) {
        closePortfolioSheet();
        return;
    }
    if (!portfolioIndex.list.some(p => p.id === id)) return;
    await flushActivePortfolio();
    localStorage.setItem(PF_ACTIVE_KEY, id);
    location.reload();
}

async function createPortfolio() {
    const input = document.getElementById('new-portfolio-name');
    const name = input.value.trim();
    if (!name) {
        input.focus();
        return;
    }
    const isFund = document.getElementById('new-portfolio-fund')?.checked === true;
    const copyGroups = !isFund && document.getElementById('new-portfolio-copy-groups').checked;
    const id = newPortfolioId();
    const cashName = isFund ? 'THB' : 'USD';

    // เริ่มต้นพอร์ตใหม่: เหลือแค่เงินสด USD ไม่ดึงหุ้นตั้งต้นของพอร์ตหลักมา
    const groups = copyGroups
        ? portfolioGroups.map(g => ({ ...g }))
        : DEFAULT_PORTFOLIO_GROUPS.map(normalizePortfolioGroup);
    const cashGroup = groups.find(g => g.kind === 'cash')?.id || 'cash';
    const set = (k, v) => localStorage.setItem(pfStorageKey(id, k), v);
    set('portfolioGroups', JSON.stringify(groups));
    set('myPortfolio', JSON.stringify([
        { name: cashName, kind: 'cash', group: cashGroup, shares: 0, avgCost: 1, target: 0, peakValue: 0, tiersDone: [false, false, false] }
    ]));
    set('deletedAssets', JSON.stringify(defaultAssets.filter(a => isFund || a.kind !== 'cash').map(a => a.name.toUpperCase())));
    set('strategyTargets', '2');
    set('profitTiers', JSON.stringify(profitTiers));
    set('dipBuyPct', String(dipBuyPct));
    set('activeTab', groups.find(g => g.kind !== 'cash')?.id || groups[0].id);
    set('localUpdatedAt', String(Date.now()));

    portfolioIndex.list.push(isFund ? { id, name, cur: 'THB' } : { id, name });
    portfolioIndex.updatedAt = Date.now();
    savePortfolioIndexLocal();
    await savePortfolioIndexToCloud();
    await switchPortfolio(id);
}

/* สลับประเภทพอร์ต: หุ้น US (เงินสด USD+THB) ⇄ กองทุนรวมไทย (บาทล้วน) · ข้อมูลหุ้นไม่หาย */
async function togglePortfolioType(id) {
    const p = portfolioIndex.list.find(x => x.id === id);
    if (!p) return;
    const toFund = p.cur !== 'THB';
    if (!confirm(`เปลี่ยน "${p.name}" เป็น${toFund ? 'พอร์ตกองทุนรวมไทย (บาทล้วน)' : 'พอร์ตหุ้น US (เงินสด ฿ และ $)'}?\nรายการหุ้นและจำนวนยังอยู่ครบ`)) return;
    if (toFund) p.cur = 'THB'; else delete p.cur;
    portfolioIndex.updatedAt = Date.now();
    savePortfolioIndexLocal();
    await savePortfolioIndexToCloud();
    if (id === activePortfolioId) location.reload();
    else { renderPortfolioList(); renderPortfolioSwitcher(); }
}

async function renamePortfolio(id) {
    const p = portfolioIndex.list.find(x => x.id === id);
    if (!p) return;
    const name = prompt('ชื่อพอร์ต', p.name);
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed || trimmed === p.name) return;
    p.name = trimmed;
    portfolioIndex.updatedAt = Date.now();
    savePortfolioIndexLocal();
    renderPortfolioList();
    renderPortfolioSwitcher();
    await savePortfolioIndexToCloud();
}

async function deletePortfolio(id) {
    if (id === PF_MAIN_ID) return;
    const p = portfolioIndex.list.find(x => x.id === id);
    if (!p) return;
    if (!confirm(`ลบพอร์ต "${p.name}" และข้อมูลทั้งหมดในพอร์ตนี้?\nลบแล้วกู้คืนไม่ได้`)) return;

    portfolioIndex.list = portfolioIndex.list.filter(x => x.id !== id);
    if (!portfolioIndex.deleted.includes(id)) portfolioIndex.deleted.push(id);
    portfolioIndex.updatedAt = Date.now();
    savePortfolioIndexLocal();
    removePortfolioLocalData(id);
    await savePortfolioIndexToCloud();
    if (sb) {
        const { error } = await sb.from('portfolios').delete().eq('sync_key', pfSyncKey(id));
        if (error) console.warn('cloud delete portfolio', error);
    }

    if (id === activePortfolioId) {
        localStorage.setItem(PF_ACTIVE_KEY, PF_MAIN_ID);
        location.reload();
        return;
    }
    renderPortfolioList();
}

function removePortfolioLocalData(id) {
    const prefix = pfStorageKey(id, '');
    for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) localStorage.removeItem(k);
    }
}

async function savePortfolioIndexToCloud() {
    if (!sb || !PF_INDEX_SYNC_KEY) return;
    const { error } = await sb.from('portfolios').upsert({
        sync_key: PF_INDEX_SYNC_KEY,
        data: { version: 1, ...portfolioIndex },
        updated_at: new Date().toISOString()
    }, { onConflict: 'sync_key' });
    if (error) console.warn('cloud save portfolio list', error);
}

/* โหลดรายชื่อพอร์ตจากคลาวด์ — ชุดที่แก้ล่าสุดชนะ ส่วนพอร์ตที่ถูกลบจะถูกลบทุกเครื่อง */
async function syncPortfolioIndex() {
    if (!sb || !PF_INDEX_SYNC_KEY) return;
    const { data, error } = await sb
        .from('portfolios')
        .select('data')
        .eq('sync_key', PF_INDEX_SYNC_KEY)
        .maybeSingle();
    if (error) {
        console.warn('cloud load portfolio list', error);
        return;
    }
    const cloud = data?.data ? normalizePortfolioIndex(data.data) : null;
    if (!cloud) {
        if (portfolioIndex.list.length > 1 || portfolioIndex.deleted.length) await savePortfolioIndexToCloud();
        return;
    }
    const deleted = [...new Set([...cloud.deleted, ...portfolioIndex.deleted])];
    const newer = cloud.updatedAt > portfolioIndex.updatedAt ? cloud : portfolioIndex;
    const older = newer === cloud ? portfolioIndex : cloud;
    const list = newer.list.map(p => ({ ...p }));
    // พอร์ตที่มีแค่อีกฝั่ง (สร้างคนละเครื่องพร้อมกัน) ยังเก็บไว้
    for (const p of older.list) {
        if (!list.some(x => x.id === p.id)) list.push({ ...p });
    }
    const merged = normalizePortfolioIndex({
        list,
        deleted,
        fx: newer.fx,
        updatedAt: Math.max(cloud.updatedAt, portfolioIndex.updatedAt)
    });
    const changedLocal = JSON.stringify(merged) !== JSON.stringify(portfolioIndex);
    const changedCloud = JSON.stringify(merged) !== JSON.stringify(cloud);
    portfolioIndex = merged;
    savePortfolioIndexLocal();
    merged.deleted.forEach(id => {
        if (id !== activePortfolioId) removePortfolioLocalData(id);
    });
    if (changedCloud) await savePortfolioIndexToCloud();
    if (changedLocal) {
        if (!portfolioIndex.list.some(p => p.id === activePortfolioId)) {
            localStorage.setItem(PF_ACTIVE_KEY, PF_MAIN_ID);
            location.reload();
            return;
        }
        renderPortfolioSwitcher();
        renderPortfolioList();
        applyFxMode();
        renderFxRate();
        updateFxModeButtons();
        if (usdThbRate > 0) recalculate();
    }
}

document.getElementById('new-portfolio-name').addEventListener('keydown', e => {
    if (e.key === 'Enter') createPortfolio();
});

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncPortfolioIndex();
});

async function bootstrap() {
    // เรทเงินบาทล่าสุดที่จำไว้ → ยอดบาทขึ้นทันทีระหว่างรอเรทสด
    let fxSaved = 0;
    try { fxSaved = Number(localStorage.getItem('fxMid:v1')); } catch { /* ignore */ }
    if (!(usdThbMid > 0) && fxSaved > 0) { usdThbMid = fxSaved; applyFxMode(); }
    updateCurrencyButton();
    updateFxModeButtons();
    renderPortfolioSwitcher();
    renderAndCalculate();
    // เปิดหน้า: ราคาสดชุดแรกมาถึง → แจ้งเป็นป๊อปอัปครั้งเดียว
    fetchPrices(true).then(r => {
        if (!r || r.busy || !r.total) return;
        const time = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
        if (r.failed === r.total) showToast('อัปเดตราคาไม่สำเร็จ · ใช้ราคาล่าสุดที่จำไว้', 'error');
        else showToast(`✓ อัปเดตราคาล่าสุด · ${time}`);
    }).catch(() => {});
    await initCloudSync();
    await syncPortfolioIndex();
    applyPortfolioRepair();
    if (pendingPortfolioRepairSync) {
        persistPortfolio();
        await flushCloudSave();
        pendingPortfolioRepairSync = false;
    }
    renderAndCalculate();
    fetchUsdThbRate();
    fetchPrices(true);
}

bootstrap();


/* ── ย้ายสินทรัพย์ไปพอร์ตอื่น ──
 * อ่านข้อมูลพอร์ตปลายทาง (ในเครื่อง หรือจากคลาวด์ถ้าใหม่กว่า) → เพิ่ม/รวมหุ้น → บันทึกทั้งในเครื่องและคลาวด์ → ลบออกจากพอร์ตนี้ */
let moveSheetIndex = null;

function openMoveSheet(index) {
    const asset = myPortfolio[index];
    if (!asset) return;
    moveSheetIndex = index;
    document.getElementById('move-title').textContent = `ย้าย ${asset.name} ไปพอร์ต`;
    const others = portfolioIndex.list.filter(p => p.id !== activePortfolioId && (p.cur === 'THB') === IS_FUND_PF);
    document.getElementById('move-list').innerHTML = others.map(p => {
        const assets = readPortfolioAssets(p.id);
        const has = assets?.some(x => String(x.name).toUpperCase() === asset.name.toUpperCase());
        const meta = assets ? `${assets.filter(x => x.kind !== 'cash').length} สินทรัพย์${has ? ` · มี ${escapePfHtml(asset.name)} อยู่แล้ว (รวมจำนวนหุ้น)` : ''}` : 'ยังไม่ได้เปิดในเครื่องนี้';
        return `<button type="button" class="pf-pick move-pick" onclick="moveAssetTo('${p.id}')">
            <span class="pf-check">⇄</span>
            <span class="pf-info"><span class="pf-name">${escapePfHtml(p.name)}</span><span class="pf-meta">${meta}</span></span>
        </button>`;
    }).join('');
    document.getElementById('move-overlay').classList.add('open');
}

function closeMoveSheet(e) {
    if (e && e.target !== document.getElementById('move-overlay')) return;
    document.getElementById('move-overlay').classList.remove('open');
    moveSheetIndex = null;
}

function readPortfolioState(id) {
    const get = k => localStorage.getItem(pfStorageKey(id, k));
    const json = (k, d) => { try { const v = JSON.parse(get(k) || 'null'); return v ?? d; } catch { return d; } };
    const portfolio = json('myPortfolio', null);
    if (!Array.isArray(portfolio)) return null;
    return {
        version: 1,
        portfolio,
        profitTiers: json('profitTiers', profitTiers),
        dipBuyPct: Number(get('dipBuyPct')) || dipBuyPct,
        activeTab: get('activeTab') || '',
        strategyTargets: get('strategyTargets') || '2',
        portfolioGroups: json('portfolioGroups', DEFAULT_PORTFOLIO_GROUPS),
        deletedAssets: json('deletedAssets', []),
        updatedAt: Number(get('localUpdatedAt')) || 0
    };
}

function writePortfolioState(id, s) {
    const set = (k, v) => localStorage.setItem(pfStorageKey(id, k), v);
    set('myPortfolio', JSON.stringify(s.portfolio));
    set('portfolioGroups', JSON.stringify(s.portfolioGroups));
    set('deletedAssets', JSON.stringify(s.deletedAssets));
    set('profitTiers', JSON.stringify(s.profitTiers));
    set('dipBuyPct', String(s.dipBuyPct));
    if (s.activeTab) set('activeTab', s.activeTab);
    set('strategyTargets', s.strategyTargets || '2');
    set('localUpdatedAt', String(s.updatedAt));
}

async function moveAssetTo(targetId) {
    const index = moveSheetIndex;
    const asset = myPortfolio[index];
    const target = portfolioIndex.list.find(p => p.id === targetId);
    if (!asset || !target) return;
    const sym = asset.name.toUpperCase();
    const list = document.getElementById('move-list');
    list.classList.add('busy');

    // 1) ข้อมูลพอร์ตปลายทางล่าสุด
    let state = readPortfolioState(targetId);
    const targetSyncKey = pfSyncKey(targetId);
    if (sb && targetSyncKey) {
        const { data, error } = await sb.from('portfolios').select('data, updated_at').eq('sync_key', targetSyncKey).maybeSingle();
        if (error) {
            list.classList.remove('busy');
            showToast('เชื่อมคลาวด์ไม่ได้ ย้ายไม่สำเร็จ ลองใหม่อีกครั้ง', 'error');
            return;
        }
        const cloud = data?.data;
        const cloudAt = Math.max(Number(cloud?.updatedAt) || 0, data ? new Date(data.updated_at).getTime() : 0);
        if (Array.isArray(cloud?.portfolio) && (!state || cloudAt > state.updatedAt)) state = { ...state, ...cloud, version: 1 };
    }
    if (!state) {
        const groups = DEFAULT_PORTFOLIO_GROUPS.map(normalizePortfolioGroup);
        state = {
            version: 1,
            portfolio: [{ name: 'USD', kind: 'cash', group: groups.find(g => g.kind === 'cash')?.id || 'cash', shares: 0, avgCost: 1, target: 0, peakValue: 0, tiersDone: [false, false, false] }],
            profitTiers, dipBuyPct, activeTab: groups[0].id, strategyTargets: '2', portfolioGroups: groups,
            deletedAssets: defaultAssets.filter(a => a.kind !== 'cash').map(a => a.name.toUpperCase()), updatedAt: 0
        };
    }

    // 2) กลุ่มปลายทาง: ใช้กลุ่มเดิมถ้ามี ไม่งั้นหากลุ่มประเภทเดียวกัน
    const groups = (state.portfolioGroups || []).map(normalizePortfolioGroup);
    const kind = asset.kind || inferKind(asset.name, asset.group);
    const srcGroup = resolveAssetGroup(asset);
    const group = groups.some(g => g.id === srcGroup) ? srcGroup
        : (groups.find(g => g.kind === (kind === 'cash' ? 'cash' : kind)) || groups.find(g => g.kind !== 'cash') || groups[0])?.id || srcGroup;
    const cash = isCashAsset(asset);

    // 3) เพิ่ม หรือรวมกับตัวเดิม (ถัวต้นทุนตามจำนวนหุ้น)
    const portfolio = state.portfolio.map(x => ({ ...x }));
    const existing = portfolio.find(x => String(x.name).toUpperCase() === sym);
    if (existing) {
        const s1 = Number(existing.shares) || 0, s2 = Number(asset.shares) || 0;
        const total = s1 + s2;
        existing.avgCost = cash ? 1 : (total > 0 ? ((Number(existing.avgCost) || 0) * s1 + (Number(asset.avgCost) || 0) * s2) / total : (existing.avgCost || asset.avgCost || 0));
        existing.shares = total;
    } else {
        portfolio.push({
            name: asset.name, kind, group,
            shares: asset.shares || 0, avgCost: cash ? 1 : (asset.avgCost || 0),
            target: 0, peakValue: asset.peakValue || 0, tiersDone: asset.tiersDone || [false, false, false]
        });
    }
    state = {
        ...state,
        portfolio,
        portfolioGroups: groups,
        deletedAssets: (state.deletedAssets || []).map(n => String(n).toUpperCase()).filter(n => n !== sym),
        updatedAt: Date.now()
    };

    // 4) บันทึกปลายทาง: คลาวด์ก่อน (ถ้ามี) แล้วค่อยในเครื่อง
    if (sb && targetSyncKey) {
        const { error } = await sb.from('portfolios').upsert({ sync_key: targetSyncKey, data: state, updated_at: new Date().toISOString() }, { onConflict: 'sync_key' });
        if (error) {
            list.classList.remove('busy');
            showToast('บันทึกพอร์ตปลายทางไม่สำเร็จ ยังไม่ได้ย้าย', 'error');
            return;
        }
    }
    writePortfolioState(targetId, state);

    // 5) เอาออกจากพอร์ตนี้
    list.classList.remove('busy');
    closeMoveSheet();
    if (assetSheetIndex === index) closeAssetSheet();
    if (!cash) markAssetDeleted(asset.name);
    myPortfolio.splice(index, 1);
    persistPortfolio();
    flushCloudSave();
    renderAndCalculate();
    showToast(existing ? `รวม ${asset.name} เข้ากับ ${target.name} แล้ว` : `ย้าย ${asset.name} ไป ${target.name} แล้ว · ตั้งสัดส่วนเป้าในพอร์ตนั้นอีกครั้ง`);
}
//#endregion 09-portfolios.js

//#region 10-trade.js
/* หน้าปรับพอร์ต · กระเป๋าเงิน · ซื้อขาย · แผนซื้อ 3 ไม้ · คำนวณถัวเฉลี่ย
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */


/* ── ซื้อ / ขาย (เงินเข้า-ออกเงินสด USD) · เติม / ถอนเงินสด ── */
function cashAssetUsd(create) {
    let c = myPortfolio.find(x => isCashAsset(x) && String(x.name).toUpperCase() === CASH_NAME);
    if (!c && create) {
        c = { name: CASH_NAME, kind: 'cash', group: getCashGroupId(), shares: 0, avgCost: 1, target: 0, peakValue: 0, tiersDone: [false, false, false] };
        myPortfolio.push(c);
        deletedAssets = deletedAssets.filter(n => n !== CASH_NAME);
        store.setItem('deletedAssets', JSON.stringify(deletedAssets));
    }
    return c || null;
}

/* เงินสดสำหรับซื้อ/ขายในพอร์ตดอลลาร์: เก็บเป็นบาท (เติมเป็นบาท) แต่ซื้อขายเป็นดอลลาร์ → แปลงตามเรตตอนนั้น
 * ยอดดอลลาร์เดิม (ถ้ามี) ใช้ก่อน · เงินจากการขายเข้าเป็นบาท */
function walletUsd() {
    const usd = cashAssetUsd(false), thb = myPortfolio.find(isThbCash), rate = fxRateNow();
    return (usd?.shares || 0) + (thb && rate > 0 ? (thb.shares || 0) / rate : 0);
}
function walletText() {
    const thb = myPortfolio.find(isThbCash), usd = cashAssetUsd(false), rate = fxRateNow();
    if (!thb) return fmtTrade(usd?.shares || 0);
    const baht = (thb.shares || 0) + (rate > 0 ? (usd?.shares || 0) * rate : 0);
    return `฿${fmt(baht, 0)} ≈ ${fmtTrade(walletUsd())}`;
}
function walletPay(amountUsd) {
    const usd = cashAssetUsd(false), thb = myPortfolio.find(isThbCash), rate = fxRateNow();
    let left = amountUsd;
    if (usd && usd.shares > 0) { const t = Math.min(left, usd.shares); usd.shares = Math.round((usd.shares - t) * 100) / 100; left -= t; }
    if (left > 0.004 && thb && rate > 0) thb.shares = Math.round(((thb.shares || 0) - left * rate) * 100) / 100;
    else if (left > 0.004 && usd) usd.shares = Math.round(((usd.shares || 0) - left) * 100) / 100;
}
/* จ่าย/รับเป็นบาท (ตัวเงินบาทในพอร์ตดอลลาร์): ใช้เงินสดบาทก่อน ที่ขาดหักจากดอลลาร์ตามเรต */
function walletPayThb(amountThb) {
    const thb = myPortfolio.find(isThbCash) || fixThbCash(), rate = fxRateNow();
    const take = Math.min(amountThb, Math.max(0, thb.shares || 0));
    thb.shares = Math.round(((thb.shares || 0) - take) * 100) / 100;
    const left = amountThb - take;
    if (left > 0.004 && rate > 0) {
        const usd = cashAssetUsd(true);
        usd.shares = Math.round(((usd.shares || 0) - left / rate) * 100) / 100;
    }
}
function walletReceiveThb(amountThb) {
    const thb = myPortfolio.find(isThbCash) || fixThbCash();
    thb.shares = Math.round(((thb.shares || 0) + amountThb) * 100) / 100;
}
function fixThbCash() {
    const c = { name: 'THB', kind: 'cash', group: getCashGroupId(), shares: 0, avgCost: 1, target: 0, peakValue: 0, tiersDone: [false, false, false] };
    myPortfolio.push(c);
    return c;
}
function walletReceive(amountUsd) {
    const thb = myPortfolio.find(isThbCash), rate = fxRateNow();
    if (thb && rate > 0) { thb.shares = Math.round(((thb.shares || 0) + amountUsd * rate) * 100) / 100; return; }
    const usd = cashAssetUsd(true);
    usd.shares = Math.round(((usd.shares || 0) + amountUsd) * 100) / 100;
}

function parseTradeNum(id) {
    const v = parseFloat(String(document.getElementById(id)?.value || '').replace(/,/g, ''));
    return Number.isFinite(v) && v > 0 ? v : null;
}

function renderCashBox(index, asset) {
    const thb = isThbCash(asset), rate = fxRateNow();
    // พอร์ตดอลลาร์ที่มีเงินบาท: เติม/ถอนเป็นบาทเท่านั้น · ดอลลาร์ได้จากการแลกเงิน/ขายหุ้น
    if (!thb && !IS_FUND_PF && myPortfolio.some(isThbCash)) {
        if (!(asset.shares > 0)) return '';
        return `
        <div class="trade-box">
            <div class="trade-head">$ ดอลลาร์ · คงเหลือ <b>${cashAmt(asset)}</b>${rate > 0 ? ` <small class="muted">≈ ฿${fmt((asset.shares || 0) * rate, 0)}</small>` : ''}</div>
            <p class="avg-note">ยอดดอลลาร์เดิม · ซื้อหุ้นจะใช้ยอดนี้ก่อน แล้วค่อยใช้เงินบาท</p>
        </div>`;
    }
    return `
        <div class="trade-box">
            <div class="trade-head">💵 คงเหลือ <b>${cashAmt(asset)}</b>${thb && rate > 0 ? ` <small class="muted">≈ $${fmt((asset.shares || 0) / rate, 2)} · เรต ${rate.toFixed(2)}</small>` : ''}</div>
            <div class="asset-sheet-field">
                <label>จำนวนเงิน (${thb ? '฿' : CUR_SIGN})</label>
                <input type="text" inputmode="decimal" id="cash-amt-${index}" placeholder="0.00" autocomplete="off">
            </div>
            <div class="trade-btns">
                <button type="button" class="tb-buy" onclick="cashMove(${index}, 1)">＋ เติม</button>
                <button type="button" class="tb-sell" onclick="cashMove(${index}, -1)">− ถอน</button>
            </div>
            ${depositListHtml(asset)}
        </div>`;
}

/* รายการเติมเงินที่ส่งให้ลงทุนแมน (ล่าสุด 5) · ✕ = ใส่ผิด/ทดลอง */
/** @param {Asset} asset */
function depositListHtml(asset) {
    if (!(isThbCash(asset) || IS_FUND_PF)) return '';
    const live = liveDeposits().slice(-5).reverse();
    if (!live.length) return '';
    const d8 = t => new Date(t).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return `<div class="dep-list"><div class="dep-title">เงินลงทุนเพิ่ม → ลงทุนแมน</div>${live.map(d => `
        <div class="dep-row"><span>${d8(d.at)}</span><b>฿${fmt(d.thb, 2)}</b><button type="button" onclick="cancelDeposit('${d.id}')" aria-label="ยกเลิกรายการนี้" title="ใส่ผิด/ทดลอง → ยกเลิก">✕</button></div>`).join('')}</div>`;
}

/* แลกบาท → ดอลลาร์: หักเงินสด THB แล้วเติม USD ตามเรตตอนนี้ (ปล่อยว่าง = แลกทั้งหมด) */
function fxConvert(index) {
    const thb = myPortfolio[index];
    if (!thb || !isThbCash(thb)) return;
    const rate = fxRateNow();
    if (!(rate > 0)) { showToast('ยังโหลดเรตแลกเงินไม่ได้', 'error'); return; }
    const amt = parseTradeNum('cash-amt-' + index) ?? (thb.shares || 0);
    if (!(amt > 0)) { showToast('ไม่มีเงินบาทให้แลก', 'error'); return; }
    if (amt > (thb.shares || 0) + 1e-9) { showToast(`แลกได้ไม่เกิน ฿${fmt(thb.shares || 0, 2)}`, 'error'); return; }
    const usd = cashAssetUsd(true);
    const got = Math.round(amt / rate * 100) / 100;
    thb.shares = Math.round(((thb.shares || 0) - amt) * 100) / 100;
    usd.shares = Math.round(((usd.shares || 0) + got) * 100) / 100;
    afterTrade(thb.name, `แลก ฿${fmt(amt, 2)} → $${fmt(got, 2)} · เรต ${rate.toFixed(2)}`);
}

function renderTradeBox(index, asset) {
    const price = getPrice(asset.name);
    return `
        <div class="trade-box">
            <div class="trade-head">มี <b>${fmtShares(asset.shares)}</b> ${aUnit(asset)} · 💵 เงินสด <b id="trade-cash-left">${IS_FUND_PF ? fmtTrade(cashAssetUsd(false)?.shares || 0) : walletText()}</b></div>
            <div class="asset-sheet-grid trade-grid">
                <div class="asset-sheet-field">
                    <label>จำนวน${aUnit(asset)}</label>
                    <input type="text" inputmode="decimal" id="trade-qty" placeholder="0" autocomplete="off" oninput="updateTradeTotal()">
                </div>
                <div class="asset-sheet-field">
                    <label>${isFundAsset(asset) ? 'NAV' : 'ราคา'}/${aUnit(asset)} (${aSign(asset)})</label>
                    <input type="text" inputmode="decimal" id="trade-price" value="${price > 0 ? formatInputVal(price, aDec(asset)) : ''}" placeholder="0.00" autocomplete="off" oninput="this.dataset.touched='1';updateTradeTotal()">
                </div>
            </div>
            <div class="trade-total" id="trade-total">รวม —</div>
            <label class="trade-opt"><input type="checkbox" id="trade-use-cash" checked><span>ตัด/เข้าเงินสด</span></label>
            <div class="trade-btns">
                <button type="button" class="tb-buy" onclick="tradeAsset(${index}, 'buy')">ซื้อ</button>
                <button type="button" class="tb-sell" onclick="tradeAsset(${index}, 'sell')"${asset.shares > 0 ? '' : ' disabled'}>ขาย</button>
            </div>
        </div>`;
}

function updateTradeTotal() {
    const q = parseTradeNum('trade-qty'), p = parseTradeNum('trade-price');
    const el = document.getElementById('trade-total');
    const ta = myPortfolio[assetSheetIndex];
    const conv = ta && aFx(ta) > 0 && aCur(ta) !== PF_CUR ? ` ≈ ${fmtTrade(q * p * aFx(ta))}` : '';
    if (el) el.textContent = q && p ? `รวม ${ta ? aSign(ta) + fmt(q * p, 2) : fmtTrade(q * p)}${conv}` : 'รวม —';
    updateAvgCalc();
}

/* ── แผนซื้อ 3 ไม้: งบที่ขาดจากเป้าสัดส่วน → ตั้งซื้อที่แนวรับ 3 ระดับ (40/30/30)
 *    สูตรเดียวกับ src/lib/buy-plan.ts › trancheLevels · แตะไม้ = กรอกจำนวน/ราคาลงช่องซื้อ ── */
const BUY_SPLIT = [0.4, 0.3, 0.3];
function trancheLevels(price, supports, atr) {
    const floor = price * 0.75;
    const sup = (supports || []).filter(p => p < price * 1.02 && p >= floor).sort((a, b) => b - a);
    const step = Math.min(price * 0.07, Math.max(price * 0.03, atr > 0 ? atr : price * 0.04));
    const out = [];
    if (sup[0] != null && price <= sup[0] * 1.02) out.push({ price, now: true, why: 'ใกล้แนวรับ' });
    let n = 0;
    for (const s of sup) {
        if (out.length >= 3) break;
        if (s >= price || out.some(o => Math.abs(o.price - s) / s < 0.025)) continue;
        out.push({ price: s, now: false, why: `แนวรับ ${++n}` });
    }
    while (out.length < 3) {
        // ไม้ที่เหลือแบ่งระยะเท่า ๆ กัน ไม่ให้ลึกเกินเพดาน 25%
        const base = out.length ? out[out.length - 1].price : price;
        const st = Math.max(price * 0.01, Math.min(step, (base - floor) / (3 - out.length)));
        out.push({ price: base - st, now: false, why: `ต่ำลงอีก ${Math.round(st / price * 100)}%` });
    }
    return out.slice(0, 3);
}
let buyPlanBudget = null; // null = ใช้งบที่ขาดจากเป้าอัตโนมัติ
/** @param {Asset} asset */
function buyPlanDefault(asset) {
    const total = myPortfolio.reduce((s, a) => s + (a.value || 0), 0);
    const cash = myPortfolio.filter(isCashAsset).reduce((s, a) => s + (a.value || 0), 0);
    if (!(total > 0) || !(asset.target > 0)) return null;
    const gap = asset.target - (asset.value / total) * 100;
    if (gap <= 0.5) return null;
    const amt = gap / 100 * total;
    return { amount: Math.round(cash > 0 ? Math.min(amt, cash) : amt), gap };
}
/** @param {Asset} asset */
function renderBuyPlan(asset) {
    if (IS_FUND_PF) return '';
    const c = priceCache[asset.name], price = getPrice(asset.name);
    if (!c || !(price > 0) || !Array.isArray(c.supports)) return '';
    const def = buyPlanDefault(asset);
    let saved = 0;
    try { saved = Number(localStorage.getItem('buyBudget')) || 0; } catch { /* ignore */ }
    const budget = buyPlanBudget ?? def?.amount ?? (saved || 500);
    if (!(budget > 0)) return '';
    const lv = trancheLevels(price, c.supports, c.atr);
    // งบเป็นสกุลของพอร์ต → แปลงเป็นสกุลของหุ้นตัวนี้ (เช่น หุ้นไทยในพอร์ตดอลลาร์)
    const fx = aFx(asset);
    if (!(fx > 0)) return '';
    const nb = budget / fx, S$ = aSign(asset), U = aUnit(asset);
    const tr = lv.map((l, i) => ({ ...l, n: i + 1, amount: nb * BUY_SPLIT[i], shares: nb * BUY_SPLIT[i] / l.price }));
    const sh = tr.reduce((s, t) => s + t.shares, 0), avg = nb / sh;
    const hint = buyPlanBudget == null && def ? `💡 ขาดเป้า ${def.gap.toFixed(1)}% → งบที่ควรเติม` : buyPlanBudget == null && !def ? '✅ ถึงเป้าแล้ว' : '';
    const stage4 = priceCache[asset.name]?.stage?.stage === 4 ? '<p class="bp-stage4">⚠️ Stage 4 ขาลง · รอตั้งฐานก่อนค่อยเติม</p>' : '';
    return `
        <div class="trade-box bp-box">
            <div class="avg-top">
                <span class="avg-title">แผนซื้อ 3 ไม้</span>
                <label class="bp-budget">งบ ${CUR_SIGN}<input type="number" inputmode="decimal" min="0" value="${Math.round(budget)}" oninput="setBuyPlanBudget(this.value)" aria-label="งบซื้อ"></label>
            </div>
            ${hint ? `<p class="bp-hint">${hint}</p>` : ''}
            ${stage4}
            <ol class="bp-list">
                ${tr.map(t => `
                <li class="${t.now ? 'now' : ''}" onclick="useTranche(${t.price}, ${t.shares})" role="button" tabindex="0" title="แตะเพื่อกรอกลงช่องซื้อ">
                    <span class="bp-n">ไม้ ${t.n}</span>
                    <span class="bp-what"><b>${t.now ? 'ซื้อได้เลย' : `ตั้งซื้อที่ ${S$}${fmt(t.price)}`}</b><small>${t.why}</small></span>
                    <span class="bp-qty"><b>${t.shares >= 10 ? t.shares.toFixed(1) : t.shares.toFixed(2)} ${U}</b><small>${S$}${Math.round(t.amount).toLocaleString('en-US')}</small></span>
                </li>`).join('')}
            </ol>
            ${(() => {
                // ทุนทั้งตัวหลังซื้อครบ 3 ไม้ = (หุ้นเดิม × ทุนเดิม + งบ) ÷ (หุ้นเดิม + หุ้นใหม่)
                const S = Number(asset.shares) || 0, A = Number(asset.avgCost) || 0;
                if (S > 0 && A > 0) {
                    const nAvg = (S * A + nb) / (S + sh), chg = (nAvg / A - 1) * 100;
                    return `<p class="bp-sum">ทุนหลังซื้อครบ <b>${S$}${fmt(nAvg)}</b> <em class="${chg <= 0 ? '' : 'up'}">${chg <= 0 ? '−' : '+'}${Math.abs(chg).toFixed(1)}% จาก ${S$}${fmt(A)}</em></p>
                        <p class="bp-sub">ราคาเฉลี่ยของ 3 ไม้นี้ ${S$}${fmt(avg)} · ได้${U}เพิ่ม ${sh >= 10 ? sh.toFixed(1) : sh.toFixed(2)} ${U}</p>`;
                }
                return `<p class="bp-sum">ทุนเฉลี่ย <b>${S$}${fmt(avg)}</b> <em>−${((1 - avg / price) * 100).toFixed(1)}%</em></p>`;
            })()}
            <p class="avg-note">แตะไม้เพื่อกรอกช่องซื้อ</p>
        </div>`;
}
let buyPlanBudgetTimer = 0;
function setBuyPlanBudget(v) {
    const n = Number(v);
    buyPlanBudget = n > 0 ? n : null;
    if (n > 0) { try { localStorage.setItem('buyBudget', String(n)); } catch { /* ignore */ } }
    clearTimeout(buyPlanBudgetTimer);
    buyPlanBudgetTimer = setTimeout(() => {
        const asset = myPortfolio[assetSheetIndex];
        const box = document.querySelector('.bp-box');
        if (!asset || !box) return;
        const focused = document.activeElement && box.contains(document.activeElement);
        const tmp = document.createElement('div');
        tmp.innerHTML = renderBuyPlan(asset);
        const fresh = tmp.firstElementChild;
        if (!fresh) return;
        // อัปเดตเฉพาะรายการไม้ ไม่ทับช่องที่กำลังพิมพ์
        box.querySelector('.bp-list').replaceWith(fresh.querySelector('.bp-list'));
        box.querySelector('.bp-sum').replaceWith(fresh.querySelector('.bp-sum'));
        const h = box.querySelector('.bp-hint'); if (h) h.remove();
        if (!focused) box.replaceWith(fresh);
    }, 250);
}
function useTranche(price, shares) {
    const q = document.getElementById('trade-qty'), p = document.getElementById('trade-price');
    if (!q || !p) return;
    q.value = formatInputVal(shares, 4).replace(/\.?0+$/, '');
    p.value = formatInputVal(price, 2);
    p.dataset.touched = '1';
    updateTradeTotal();
    q.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const ua = myPortfolio[assetSheetIndex] || { name: '' };
    showToast(`กรอกแล้ว: ${q.value} ${aUnit(ua)} ที่ ${aSign(ua)}${fmt(price)} · กดซื้อเมื่อได้ราคานี้`);
}

/* ── คำนวณถัวเฉลี่ย: เติมเงินเท่านี้ที่ราคานี้ ต้นทุนเหลือเท่าไหร่ / อยากให้ทุนเหลือเท่านี้ ต้องเติมเท่าไหร่ ── */
let avgCalcMode = 'amount';
const avgCalcInput = { amount: '100', target: '' };
/** @param {Asset} asset */
function renderAvgCalc(asset) {
    if (!(asset.shares > 0) || !(asset.avgCost > 0)) return '';
    const sign = aSign(asset), UNIT = aUnit(asset), dec = aDec(asset);
    return `
        <div class="trade-box avg-box">
            <div class="avg-top">
                <span class="avg-title">คำนวณถัวเฉลี่ย</span>
                <div class="avg-mode" role="group" aria-label="วิธีคำนวณ">
                    <button type="button" data-m="amount" class="${avgCalcMode === 'amount' ? 'on' : ''}" onclick="setAvgCalcMode('amount')">เติมเงิน</button>
                    <button type="button" data-m="target" class="${avgCalcMode === 'target' ? 'on' : ''}" onclick="setAvgCalcMode('target')">ทุนเป้าหมาย</button>
                </div>
            </div>
            <div class="avg-now">
                <span>ทุนตอนนี้ <b>${sign}${fmt(asset.avgCost, dec)}</b></span>
                <span>${fmtShares(asset.shares)} ${UNIT} · รวม <b>${sign}${fmt(asset.shares * asset.avgCost, 2)}</b></span>
            </div>
            <div class="asset-sheet-field">
                <label id="avg-in-label">${avgCalcMode === 'amount' ? `เติมเงิน (${sign})` : `อยากให้ทุนเหลือ (${sign}/${UNIT})`}</label>
                <input type="text" inputmode="decimal" id="avg-in" value="${avgCalcInput[avgCalcMode]}" placeholder="${avgCalcMode === 'amount' ? '100' : formatInputVal(asset.avgCost * 0.95, dec)}" autocomplete="off" oninput="avgCalcInput[avgCalcMode]=this.value;updateAvgCalc()">
            </div>
            <div class="avg-out" id="avg-out" aria-live="polite"></div>
            <p class="avg-hint">ใช้ราคาในช่องด้านบน · เปลี่ยนราคาเพื่อลองราคาอื่น</p>
        </div>`;
}
function setAvgCalcMode(m) {
    avgCalcMode = m;
    const asset = myPortfolio[assetSheetIndex];
    const box = document.querySelector('.avg-box');
    if (!asset || !box) return;
    box.outerHTML = renderAvgCalc(asset);
    updateAvgCalc();
}
function updateAvgCalc() {
    const out = document.getElementById('avg-out');
    const asset = myPortfolio[assetSheetIndex];
    if (!out || !asset) return;
    const S = Number(asset.shares) || 0, A = Number(asset.avgCost) || 0;
    const p = parseTradeNum('trade-price') || getPrice(asset.name);
    const v = parseTradeNum('avg-in');
    const dec = aDec(asset), UNIT = aUnit(asset), sign = aSign(asset);
    const money = n => `${sign}${fmt(n, dec)}`;
    if (!(p > 0) || !(S > 0) || !(A > 0)) { out.innerHTML = ''; return; }
    const warn = p >= A ? `<p class="avg-warn">ราคา ${money(p)} ไม่ต่ำกว่าทุน ${money(A)} · ซื้อเพิ่มตอนนี้ทุนเฉลี่ยจะไม่ลดลง</p>` : '';
    let M, q;
    if (avgCalcMode === 'amount') {
        if (!v) { out.innerHTML = warn; return; }
        M = v; q = M / p;
    } else {
        if (warn) { out.innerHTML = warn; return; }
        if (!v) { out.innerHTML = ''; return; }
        if (v >= A) { out.innerHTML = `<p class="avg-warn">ทุนเป้าหมายต้องต่ำกว่าทุนตอนนี้ ${money(A)}</p>`; return; }
        if (v <= p) { out.innerHTML = `<p class="avg-warn">ทุนต่ำกว่าราคา ${money(p)} ไม่ได้ ไม่ว่าซื้อเพิ่มเท่าไหร่</p>`; return; }
        // (S·A + M) / (S + M/p) = T  →  M = S(A − T) / (1 − T/p) · ติดลบเมื่อ T > p → ใช้สูตรเดียวกันกลับเครื่องหมาย
        q = S * (A - v) / (v - p); M = q * p;
    }
    const newAvg = (S * A + M) / (S + q);
    const dropPct = (newAvg / A - 1) * 100;
    const needOld = (A / p - 1) * 100, needNew = (newAvg / p - 1) * 100;
    out.innerHTML = warn + `
        <div class="avg-grid">
            <div><small>${avgCalcMode === 'amount' ? `ได้เพิ่ม` : 'ต้องเติม'}</small><b>${avgCalcMode === 'amount' ? `${fmtShares(q)} ${UNIT}` : money(M)}</b>${avgCalcMode === 'target' ? `<em>${fmtShares(q)} ${UNIT}</em>` : ''}</div>
            <div><small>ทุนเฉลี่ยใหม่</small><b>${money(newAvg)}</b><em class="${dropPct <= 0 ? 'gain' : 'loss'}">${dropPct <= 0 ? '−' : '+'}${fmt(Math.abs(dropPct), 2)}% จาก ${money(A)}</em></div>
            <div><small>ราคาต้องขึ้นอีกเพื่อคุ้มทุน</small><b>${needNew > 0 ? `+${fmt(needNew, 2)}%` : 'กำไรแล้ว'}</b><em>เดิม ${needOld > 0 ? `+${fmt(needOld, 2)}%` : 'กำไรอยู่'}</em></div>
            <div><small>ถือรวม</small><b>${fmtShares(S + q)} ${UNIT}</b><em>ทุนรวม ${money(S * A + M)}</em></div>
        </div>
        <button type="button" class="avg-use" onclick="useAvgCalc(${q})">ใส่จำนวน ${fmtShares(q)} ${UNIT} ในช่องซื้อ</button>`;
}
function useAvgCalc(q) {
    const el = document.getElementById('trade-qty');
    if (!el) return;
    el.value = formatSharesInput ? formatSharesInput(q) : String(Math.round(q * 100) / 100);
    updateTradeTotal();
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function afterTrade(name, msg, kind) {
    syncAssetValues();
    persistPortfolio();
    flushCloudSave();
    renderAndCalculate();
    if (assetSheetIndex != null) {
        assetSheetIndex = myPortfolio.findIndex(a => a.name === name);
        refreshAssetSheet();
    }
    showToast(msg, kind);
}

function tradeAsset(index, side) {
    const asset = myPortfolio[index];
    if (!asset || isCashAsset(asset)) return;
    const q = parseTradeNum('trade-qty'), p = parseTradeNum('trade-price');
    const UNIT = aUnit(asset), px = n => aSign(asset) + fmt(n, 2);
    if (!q || !p) { showToast(`ใส่จำนวน${UNIT}และราคาก่อน`, 'error'); return; }
    const useCash = document.getElementById('trade-use-cash')?.checked;
    const amount = q * p;   // สกุลของตัวนี้
    // ตัวเงินบาทในพอร์ตดอลลาร์ (กองทุน/หุ้นไทย): ใช้/รับเงินสดบาทก่อน ที่ขาดค่อยแลกจากดอลลาร์
    const thbInUsd = !IS_FUND_PF && aCur(asset) === 'THB';
    const rate = fxRateNow();
    if (thbInUsd && useCash && !(rate > 0)) { showToast('ยังโหลดเรตแลกเงินไม่ได้ ลองใหม่อีกครั้ง', 'error'); return; }
    const amountBase = thbInUsd ? amount / rate : amount;
    const shares = Number(asset.shares) || 0, avg = Number(asset.avgCost) || 0;
    if (side === 'buy') {
        /** @type {any} พอร์ตกองทุน = แถวเงินสด · พอร์ตหุ้น = true (ใช้กระเป๋ารวม) */
        const cash = useCash ? (IS_FUND_PF ? cashAssetUsd(true) : true) : null;
        const have = IS_FUND_PF ? (cash?.shares || 0) : walletUsd();
        if (cash && have + 1e-9 < amountBase) {
            showToast(`เงินสดไม่พอ (มี ${IS_FUND_PF ? fmtTrade(have) : walletText()} · ต้องใช้ ${px(amount)}) · เติมเงินก่อน หรือเอาติ๊กตัดเงินสดออก`, 'error');
            return;
        }
        asset.avgCost = (shares * avg + amount) / (shares + q);
        asset.shares = Math.round((shares + q) * 1e7) / 1e7;
        if (cash) { if (IS_FUND_PF) cash.shares = Math.round(((cash.shares || 0) - amount) * 100) / 100; else if (thbInUsd) walletPayThb(amount); else walletPay(amount); }
        afterTrade(asset.name, `ซื้อ ${asset.name} ${fmtShares(q)} ${UNIT} @ ${px(p)}${cash ? ` · ตัดเงินสด ${px(amount)}` : ''}`);
    } else {
        if (q > shares + 1e-9) { showToast(`มีแค่ ${fmtShares(shares)} ${UNIT}`, 'error'); return; }
        const realized = avg > 0 ? (p - avg) * q : null;
        /** @type {any} พอร์ตกองทุน = แถวเงินสด · พอร์ตหุ้น = true (ใช้กระเป๋ารวม) */
        const cash = useCash ? (IS_FUND_PF ? cashAssetUsd(true) : true) : null;
        asset.shares = Math.max(0, Math.round((shares - q) * 1e7) / 1e7);
        if (asset.shares === 0) asset.peakValue = 0;
        if (cash) { if (IS_FUND_PF) cash.shares = Math.round(((cash.shares || 0) + amount) * 100) / 100; else if (thbInUsd) walletReceiveThb(amount); else walletReceive(amount); }
        const pl = realized == null ? '' : ` · ${realized >= 0 ? 'กำไร' : 'ขาดทุน'} ${px(Math.abs(realized))}`;
        afterTrade(asset.name, `ขาย ${asset.name} ${fmtShares(q)} ${UNIT} @ ${px(p)}${pl}${cash ? ` · เข้าเงินสด ${px(amount)}` : ''}`);
    }
}

function cashMove(index, dir) {
    const cash = myPortfolio[index];
    if (!cash || !isCashAsset(cash)) return;
    const amt = parseTradeNum('cash-amt-' + index);
    if (!amt) { showToast('ใส่จำนวนเงินก่อน', 'error'); return; }
    if (dir < 0 && amt > (cash.shares || 0) + 1e-9) { showToast(`ถอนได้ไม่เกิน ${cashAmt(cash)}`, 'error'); return; }
    cash.shares = Math.round(((cash.shares || 0) + dir * amt) * 100) / 100;
    // เติมเงิน = เงินลงทุนเพิ่ม (บาท) → ลงทุนแมนดึงไปบันทึกเอง
    // นับเป็นเงินลงทุนเพิ่มเฉพาะเงินบาท (เงินที่โอนเข้าโบรกจริง) · ปรับยอด USD = แค่แก้ตัวเลข ไม่ส่ง
    let sent = '';
    if (isThbCash(cash) || IS_FUND_PF) { recordDeposit(dir * amt); sent = ' · ส่งให้ลงทุนแมนแล้ว'; }
    afterTrade(cash.name, `${dir > 0 ? 'เติม' : 'ถอน'}เงินสด ${cashAmt(cash, amt)} · คงเหลือ ${cashAmt(cash)}${sent}`);
}
//#endregion 10-trade.js

//#region 11-plans.js
/* หน้าปรับพอร์ต · แผนการลงทุน (โปรไฟล์ / สัดส่วนกลุ่ม)
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */


/* ── จัดกลุ่มอัตโนมัติ + พอร์ตใกล้เคียงสไตล์ไหน ──
 * กลุ่มคำนวณที่เซิร์ฟเวอร์ (src/lib/portfolio-plan.ts) · ตารางสไตล์ด้านล่างเป็นสำเนาของ PROFILE_MIX */

/* จำกลุ่มของแต่ละหุ้นไว้ในเครื่อง → เปิดแอปแล้วเห็นสีกลุ่มทันที ไม่ต้องรอโหลด */
function rememberPlan(symbol, plan) {
    if (!plan || !PLAN_BUCKETS[plan.bucket]) return;
    const old = planCache[symbol];
    if (old && old.bucket === plan.bucket && old.reason === plan.reason) return;
    planCache[symbol] = { bucket: plan.bucket, reason: plan.reason || '' };
    try { localStorage.setItem(PLAN_CACHE_KEY, JSON.stringify(planCache)); } catch { /* ignore */ }
}
/** @param {Asset} asset */
function assetBucket(asset) {
    if (isCashAsset(asset)) return { bucket: 'cash', reason: '' };
    const p = priceCache[asset.name]?.plan || planCache[asset.name];
    return p && PLAN_BUCKETS[p.bucket] ? p : null;
}
/** @param {Asset} asset */
function bucketColor(asset) {
    const b = assetBucket(asset);
    return b ? PLAN_BUCKETS[b.bucket].color : '';
}
function paintBucket(card, asset) {
    const c = bucketColor(asset);
    if (c) card.style.setProperty('--bk', c); else card.style.removeProperty('--bk');
}

/* แผนของพอร์ตนี้ (มั่นคง/สมดุล/เติบโต) — เลือกเอง · ยังไม่เลือก = ใช้แบบที่ใกล้เคียงที่สุด */
function setMyPlan(id) {
    if (!PLAN_PROFILES[id]) return;
    myPlan = id;
    planView = id;
    store.setItem('myPlan', id);
    store.setItem('localUpdatedAt', String(Date.now()));
    scheduleCloudSave();
    renderPlanCard();
    showToast(`ตั้งแผนพอร์ตเป็น ${PLAN_PROFILES[id].name} แล้ว`);
}
function viewPlan(id) {
    planView = id;
    renderPlanCard();
}

function planStats() {
    const items = myPortfolio.filter(a => !isCashAsset(a) || (a.shares || 0) > 0 || (a.target || 0) > 0);
    const totalValue = items.reduce((s, a) => s + (a.value || 0), 0);
    const byValue = totalValue > 0;
    const weight = a => byValue ? (a.value || 0) : (a.target || 0);
    const total = items.reduce((s, a) => s + weight(a), 0);
    const cur = {}, names = {}, members = {};
    let unknown = 0;
    for (const a of items) {
        const b = assetBucket(a);
        if (!b) { unknown++; continue; }
        if (total > 0) cur[b.bucket] = (cur[b.bucket] || 0) + weight(a) / total * 100;
        (names[b.bucket] = names[b.bucket] || []).push(a.name);
    }
    // สมาชิกทุกตัว (รวมที่ยังไม่มีมูลค่า) สำหรับปรับเป้า
    for (const a of myPortfolio) {
        const b = assetBucket(a);
        if (b) (members[b.bucket] = members[b.bucket] || []).push(a);
    }
    const ranked = Object.entries(PLAN_PROFILES).map(([id, p]) => {
        const diff = Object.keys(PLAN_BUCKETS).reduce((s, k) => s + Math.abs((cur[k] || 0) - (p.mix[k] || 0)), 0) / 2;
        return { id, p, match: Math.max(0, 100 - diff) };
    });
    return { items, byValue, total, cur, names, members, unknown, ranked };
}

/* ปรับ % เป้าของหุ้นแต่ละตัวให้ตรงแผน: แบ่ง % ของกลุ่มตามสัดส่วนเป้าเดิมในกลุ่ม (ไม่มีเป้า → ตามมูลค่า → เท่ากัน) */
function applyPlanTargets(id) {
    const p = PLAN_PROFILES[id];
    if (!p) return;
    const { members, unknown } = planStats();
    if (unknown) { showToast(`รอจัดกลุ่มอีก ${unknown} ตัวก่อน แล้วลองใหม่`, 'warn'); return; }
    const missing = Object.keys(p.mix).filter(k => p.mix[k] > 0 && !(members[k] || []).length);
    const dropped = Object.keys(members).filter(k => !(p.mix[k] > 0)).flatMap(k => members[k].map(a => a.name));
    const lines = [`ปรับเป้าหุ้นทุกตัวให้ตรงแผน "${p.name}"?`];
    if (missing.length) lines.push(`• ยังไม่มีหุ้นในกลุ่ม: ${missing.map(k => `${PLAN_BUCKETS[k].name} ${p.mix[k]}%`).join(', ')} (เป้ารวมจะไม่ครบ 100% จนกว่าจะเพิ่มหุ้น)`);
    if (dropped.length) lines.push(`• แผนนี้ไม่มีกลุ่มของ ${dropped.join(', ')} → เป้าเป็น 0%`);
    if (!confirm(lines.join('\n'))) return;
    for (const [k, list] of Object.entries(members)) {
        const pct = p.mix[k] || 0;
        const byTarget = list.reduce((s, a) => s + (a.target || 0), 0);
        const byVal = list.reduce((s, a) => s + (a.value || 0), 0);
        list.forEach(a => {
            const w = byTarget > 0 ? (a.target || 0) / byTarget : byVal > 0 ? (a.value || 0) / byVal : 1 / list.length;
            a.target = Math.round(pct * w * 100) / 100;
        });
    }
    if (myPlan !== id) { myPlan = id; store.setItem('myPlan', id); }
    persistPortfolio();
    flushCloudSave();
    renderAndCalculate();
    showToast(`ปรับเป้าตามแผน ${p.name} แล้ว`);
}

function renderPlanCard() {
    const el = document.getElementById('plan-card');
    if (!el) return;
    if (IS_FUND_PF) { el.hidden = true; return; }
    const { items, byValue, total, cur, names, unknown, ranked } = planStats();
    if (!items.length || total <= 0) { el.hidden = true; return; }
    const best = [...ranked].sort((x, y) => y.match - x.match)[0];
    const mine = ranked.find(r => r.id === myPlan) || null;
    const head = mine || best;                       // หัวการ์ด: แผนของฉัน (ถ้าตั้งไว้) ไม่งั้นแบบที่ใกล้สุด
    // ส่งสรุปพอร์ตให้หน้าคัดหุ้น (Watchlist → น่าเติมเข้าพอร์ต)
    try {
        localStorage.setItem('rbPlanSnapshot:v1', JSON.stringify({
            plan: head.id, chosen: !!mine, portfolio: getActivePortfolioName(), cur, byValue,
            holdings: myPortfolio.filter(a => !isCashAsset(a)).map(a => String(a.name).toUpperCase()),
            updatedAt: Date.now(),
        }));
    } catch { /* ignore */ }
    const view = ranked.find(r => r.id === planView) || head;
    const keys = Object.keys(PLAN_BUCKETS).filter(k => (cur[k] || 0) > 0.05 || (view.p.mix[k] || 0) > 0)
        .sort((x, y) => (cur[y] || 0) - (cur[x] || 0) || (view.p.mix[y] || 0) - (view.p.mix[x] || 0));
    const wasOpen = el.open;
    el.hidden = false;
    el.innerHTML = `
        <summary>
            <div class="pc-top">
                <span class="pc-title">สัดส่วนสินทรัพย์</span>
                <span class="pc-match">${mine ? 'แผน' : 'ใกล้เคียง'} <b>${head.p.name}</b> <span class="pc-score" title="${mine ? 'ตรงตามแผน' : 'ความใกล้เคียง'}">${head.match.toFixed(0)}%</span></span>
                <span class="pc-chev" aria-hidden="true"></span>
            </div>
            <div class="pc-bar">${keys.filter(k => cur[k] > 0).map(k => `<i style="flex:${cur[k]};background:${PLAN_BUCKETS[k].color}" title="${PLAN_BUCKETS[k].name} ${fmt(cur[k], 1)}%"></i>`).join('')}</div>
            <div class="pc-legend">${keys.filter(k => cur[k] > 0).map(k => `<span><i style="background:${PLAN_BUCKETS[k].color}"></i>${PLAN_BUCKETS[k].name} <b>${fmt(cur[k], 0)}%</b></span>`).join('')}</div>
        </summary>
        <div class="pc-body">
            <div class="pc-profiles" role="tablist" aria-label="ดูแผน">
                ${ranked.map(r => `<button type="button" role="tab" aria-selected="${r === view}" class="${r === view ? 'on' : ''}" onclick="viewPlan('${r.id}')">
                    ${r.p.name}${r.id === myPlan ? ' <i class="pc-mine" title="แผนของคุณ"></i>' : ''}<b>${r.match.toFixed(0)}%</b></button>`).join('')}
            </div>
            <div class="pc-head"><span>กลุ่ม</span><span>${byValue ? 'ตอนนี้' : 'เป้า'}</span><span>${view.p.name}</span><span>ส่วนต่าง</span></div>
            ${keys.map(k => {
                const c = cur[k] || 0, t = view.p.mix[k] || 0, gap = c - t;
                const tone = Math.abs(gap) < 5 ? 'ok' : gap > 0 ? 'over' : 'under';
                return `<div class="pc-row">
                    <div class="pc-name"><i style="background:${PLAN_BUCKETS[k].color}"></i><span>${PLAN_BUCKETS[k].name}<small>${(names[k] || []).join(', ') || 'ยังไม่มีหุ้นในกลุ่มนี้'}</small></span></div>
                    <span class="pc-num">${fmt(c, 1)}%</span>
                    <span class="pc-num muted">${t}%</span>
                    <span class="pc-gap ${tone}">${tone === 'ok' ? '—' : `${gap > 0 ? '+' : '−'}${fmt(Math.abs(gap), 1)}`}</span>
                    <div class="pc-track"><i style="width:${Math.min(100, c)}%;background:${PLAN_BUCKETS[k].color}"></i><b style="left:${t}%" title="${view.p.name} ${t}%"></b></div>
                </div>`;
            }).join('')}
            <div class="pc-actions">
                ${view.id === myPlan
                    ? `<span class="pc-current">แผนของพอร์ตนี้</span>`
                    : `<button type="button" class="pc-btn primary" onclick="setMyPlan('${view.id}')">ใช้แผน${view.p.name}</button>`}
                <button type="button" class="pc-btn" onclick="applyPlanTargets('${view.id}')">ปรับเป้าหุ้นตามแผนนี้</button>
            </div>
            <button type="button" class="pc-edit" onclick="openProfileSheet('${view.id}')">แก้สัดส่วนของแต่ละแผน</button>
            <p class="pc-note">${unknown ? `กำลังจัดกลุ่มอีก ${unknown} รายการ · ` : ''}คิดจาก${byValue ? 'มูลค่าปัจจุบัน' : 'สัดส่วนเป้าหมาย'} · ขีดตั้ง = สัดส่วนของแผน${view.p.name} · สัดส่วนแผนเป็นตัวอย่างทั่วไป ไม่ใช่คำแนะนำการลงทุน</p>
        </div>`;
    el.open = wasOpen;
}

/* ── แผ่นแก้สัดส่วนสไตล์ ── */
let profileSheetId = 'growth';
function openProfileSheet(id) {
    profileSheetId = PLAN_PROFILES[id] ? id : 'growth';
    renderProfileSheet();
    document.getElementById('profile-overlay').classList.add('open');
}
function closeProfileSheet(e) {
    if (e && e.target !== document.getElementById('profile-overlay')) return;
    document.getElementById('profile-overlay').classList.remove('open');
}
function profileSum(id) {
    return Object.values(PLAN_PROFILES[id].mix).reduce((s, v) => s + (Number(v) || 0), 0);
}
function stepProfile(bucket, d) {
    const mix = PLAN_PROFILES[profileSheetId].mix;
    mix[bucket] = Math.max(0, Math.min(100, (Number(mix[bucket]) || 0) + d));
    if (!mix[bucket]) delete mix[bucket];
    savePlanProfiles();
    scheduleCloudSave();
    renderProfileSheet();
    renderPlanCard();
}
function setProfileValue(bucket, val) {
    const n = Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
    const mix = PLAN_PROFILES[profileSheetId].mix;
    if (n) mix[bucket] = n; else delete mix[bucket];
    savePlanProfiles();
    scheduleCloudSave();
    renderProfileSum();
    renderPlanCard();
}
function resetProfile() {
    PLAN_PROFILES[profileSheetId].mix = { ...PLAN_PROFILE_DEFAULTS[profileSheetId].mix };
    savePlanProfiles();
    scheduleCloudSave();
    renderProfileSheet();
    renderPlanCard();
}
function renderProfileSum() {
    const sum = profileSum(profileSheetId);
    const el = document.getElementById('ps-sum');
    if (!el) return;
    el.className = 'ps-sum ' + (sum === 100 ? 'ok' : 'warn');
    el.innerHTML = sum === 100 ? 'รวม 100%' : `รวม ${sum}% · ${sum > 100 ? 'เกิน' : 'ขาด'} ${Math.abs(100 - sum)}%`;
    const mix = PLAN_PROFILES[profileSheetId].mix;
    const bar = document.getElementById('ps-bar');
    if (bar) bar.innerHTML = Object.keys(PLAN_BUCKETS).filter(k => mix[k] > 0).map(k => `<i style="flex:${mix[k]};background:${PLAN_BUCKETS[k].color}"></i>`).join('');
}
function renderProfileSheet() {
    const mix = PLAN_PROFILES[profileSheetId].mix;
    document.getElementById('ps-tabs').innerHTML = Object.entries(PLAN_PROFILES).map(([id, p]) =>
        `<button type="button" class="${id === profileSheetId ? 'on' : ''}" onclick="profileSheetId='${id}';renderProfileSheet()">${p.name}</button>`).join('');
    document.getElementById('ps-rows').innerHTML = Object.keys(PLAN_BUCKETS).map(k => `
        <div class="ps-row${mix[k] ? '' : ' zero'}">
            <span class="ps-name"><i style="background:${PLAN_BUCKETS[k].color}"></i>${PLAN_BUCKETS[k].name}</span>
            <span class="ps-step">
                <button type="button" aria-label="ลด ${PLAN_BUCKETS[k].name}" onclick="stepProfile('${k}', -5)">−</button>
                <input type="text" inputmode="numeric" value="${mix[k] || 0}" aria-label="${PLAN_BUCKETS[k].name} (%)" onchange="setProfileValue('${k}', this.value)">
                <button type="button" aria-label="เพิ่ม ${PLAN_BUCKETS[k].name}" onclick="stepProfile('${k}', 5)">＋</button>
            </span>
        </div>`).join('');
    renderProfileSum();
}
//#endregion 11-plans.js

//#region 12-push-reconcile.js
/* หน้าปรับพอร์ต · แจ้งเตือนมือถือ · ตรวจยอดกับแอปโบรก
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */

/* ── แจ้งเตือนมือถือ (Web Push) ── */
const PUSH_PREFS_DEFAULT = { earnings: true, xd: true, sr: true, move: true, plan: true };
function pushSupported() {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
function isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent); }
function isStandalone() {
    try { return window.top.matchMedia('(display-mode: standalone)').matches || window.top.navigator.standalone === true; } catch { return navigator.standalone === true; }
}
function b64ToBytes(b64) {
    const s = atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, c => c.charCodeAt(0));
}
/* ทำงานแจ้งเตือนผ่านหน้าหลัก (ไม่ใช่ในกรอบ iframe) — Android บางเครื่องไม่เด้งขออนุญาตจากใน iframe ทำให้ค้าง */
const PUSH_WIN = (() => { try { return window.top && window.top.navigator ? window.top : window; } catch { return window; } })();
const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(label)), ms))]);
async function pushRegistration() {
    const sw = PUSH_WIN.navigator.serviceWorker;
    const reg = await withTimeout(sw.register('/sw.js'), 15000, 'ลงทะเบียน service worker ไม่ทัน');
    await withTimeout(sw.ready, 15000, 'service worker ยังไม่พร้อม ลองปิดแอปแล้วเปิดใหม่');
    return reg;
}
function readPushPrefs() {
    const prefs = { ...PUSH_PREFS_DEFAULT };
    document.querySelectorAll('#push-opts input[data-prefs]').forEach(i => { i.dataset.prefs.split(',').forEach(k => { prefs[k] = i.checked; }); });
    return prefs;
}
function renderPush(state) {
    const btn = document.getElementById('push-btn');
    const opts = document.getElementById('push-opts');
    const hint = document.getElementById('push-hint');
    if (!btn) return;
    const testRow = document.getElementById('push-test-row');
    const logRow = document.getElementById('push-log-row');
    if (!pushSupported()) {
        btn.disabled = true;
        hint.textContent = isIOS() ? 'iPhone: กดแชร์ › "เพิ่มไปยังหน้าจอโฮม" แล้วเปิดจากไอคอน' : 'เบราว์เซอร์นี้ไม่รองรับแจ้งเตือน';
        return;
    }
    if (isIOS() && !isStandalone()) {
        hint.textContent = 'iPhone: กดแชร์ › "เพิ่มไปยังหน้าจอโฮม" แล้วเปิดจากไอคอนก่อน';
    }
    const on = !!state?.subscribed;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-checked', String(on));
    btn.disabled = false;
    opts.hidden = !on;
    if (testRow) testRow.hidden = !on;
    if (logRow) logRow.hidden = !on;
    if (!(isIOS() && !isStandalone()) && PUSH_WIN.Notification.permission !== 'denied') hint.textContent = on ? 'เปิดอยู่บนเครื่องนี้' : 'ปิดอยู่ · แตะสวิตช์เพื่อเปิด';
    if (state?.prefs) document.querySelectorAll('#push-opts input[data-prefs]').forEach(i => { i.checked = i.dataset.prefs.split(',').some(k => state.prefs[k] !== false); });
    if (PUSH_WIN.Notification.permission === 'denied') hint.textContent = 'ถูกบล็อกไว้ · เปิดสิทธิ์แจ้งเตือนของเว็บนี้ในตั้งค่าเบราว์เซอร์';
}
async function refreshPushState() {
    if (!pushSupported()) return renderPush(null);
    try {
        const reg = await PUSH_WIN.navigator.serviceWorker.getRegistration('/');
        const sub = reg && await reg.pushManager.getSubscription();
        if (!sub) return renderPush({ subscribed: false });
        const res = await fetch('/api/push/subscribe?check=1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        const st = res.ok ? await res.json() : { subscribed: false };
        // เคยเปิดไว้ แต่เซิร์ฟเวอร์ลืม (การสมัครหมดอายุ/ถูกล้าง) → สมัครใหม่ให้เองเงียบ ๆ
        if (!st.subscribed && PUSH_WIN.Notification.permission === 'granted' && localStorage.getItem('pushWanted') !== '0') {
            let prefs = PUSH_PREFS_DEFAULT;
            try { prefs = { ...PUSH_PREFS_DEFAULT, ...JSON.parse(localStorage.getItem('pushPrefs') || '{}') }; } catch { /* ignore */ }
            const r2 = await fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON(), prefs }) });
            if (r2.ok) return renderPush({ subscribed: true, prefs });
        }
        // บั๊กเดิม: เปิดสวิตช์แล้วบันทึกว่าไม่รับสักประเภท → ถ้าผู้ใช้ไม่เคยแตะเลือกเอง ให้เปิดทุกประเภทกลับมา
        if (st.subscribed && st.prefs && !Object.values(st.prefs).some(Boolean) && localStorage.getItem('pushPrefsTouched') !== '1') {
            const prefs = { ...PUSH_PREFS_DEFAULT };
            const r3 = await fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON(), prefs }) });
            if (r3.ok) { st.prefs = prefs; try { localStorage.setItem('pushPrefs', JSON.stringify(prefs)); } catch { /* ignore */ } }
        }
        renderPush(st);
    } catch { renderPush({ subscribed: false }); }
}
async function togglePush() {
    const btn = document.getElementById('push-btn');
    if (!pushSupported() || !btn) return;
    btn.disabled = true;
    try {
        const reg = await pushRegistration();
        const existing = await reg.pushManager.getSubscription();
        if (btn.classList.contains('on') && existing) {
            await fetch('/api/push/subscribe', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: existing.endpoint }) });
            await existing.unsubscribe();
            try { localStorage.setItem('pushWanted', '0'); } catch { /* ignore */ }
            showToast('ปิดแจ้งเตือนแล้ว');
            return renderPush({ subscribed: false });
        }
        const perm = await withTimeout(PUSH_WIN.Notification.requestPermission(), 30000, 'ไม่มีหน้าต่างขออนุญาตเด้งขึ้นมา · ดูไอคอนกระดิ่งที่แถบที่อยู่ หรือเปิดสิทธิ์แจ้งเตือนในตั้งค่าแอป');
        if (perm !== 'granted') { showToast(perm === 'denied' ? 'ถูกบล็อกไว้ · เปิดสิทธิ์แจ้งเตือนในตั้งค่าเบราว์เซอร์/แอป' : 'ยังไม่ได้อนุญาตแจ้งเตือน', 'error'); return renderPush({ subscribed: false }); }
        const { publicKey } = await (await fetch('/api/push/key')).json();
        if (!publicKey) throw new Error('no key');
        const sub = existing || await withTimeout(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }), 20000, 'สมัครกับบริการแจ้งเตือนของเครื่องไม่ทัน');
        const res = await fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON(), prefs: readPushPrefs() }) });
        if (!res.ok) throw new Error('save');
        try { localStorage.setItem('pushWanted', '1'); localStorage.setItem('pushPrefs', JSON.stringify(readPushPrefs())); } catch { /* ignore */ }
        showToast('เปิดแจ้งเตือนแล้ว · ลองกด "ส่งทดสอบ"');
        renderPush({ subscribed: true, prefs: readPushPrefs() });
    } catch (e) {
        // บอกสาเหตุจริง จะได้แก้ถูกจุด
        const msg = String(e && (e.message || e.name) || e).slice(0, 80);
        showToast(`เปิดแจ้งเตือนไม่สำเร็จ · ${msg}`, 'error');
        renderPush({ subscribed: false });
    } finally { btn.disabled = false; }
}
async function savePushPrefs(byUser) {
    try {
        if (byUser) { try { localStorage.setItem('pushPrefsTouched', '1'); } catch { /* ignore */ } }
        const reg = await PUSH_WIN.navigator.serviceWorker.getRegistration('/');
        const sub = reg && await reg.pushManager.getSubscription();
        try { localStorage.setItem('pushPrefs', JSON.stringify(readPushPrefs())); } catch { /* ignore */ }
        if (!sub) return;
        await fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON(), prefs: readPushPrefs() }) });
    } catch { /* ignore */ }
}
async function testPush() {
    try {
        const res = await fetch('/api/push/test', { method: 'POST' });
        const j = await res.json();
        showToast(res.ok ? (j.sent ? 'ส่งแล้ว · ดูแจ้งเตือนบนเครื่อง' : 'ไม่มีเครื่องที่รับได้') : (j.error || 'ส่งไม่สำเร็จ'), res.ok && j.sent ? 'success' : 'error');
    } catch { showToast('ส่งไม่สำเร็จ', 'error'); }
}
refreshPushState();



/* ── ตรวจยอดกับ Dime: แก้จำนวนหุ้น/ต้นทุนทุกตัวในหน้าเดียว (ทศนิยม 2 ตำแหน่ง) ── */
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
function openReconcileSheet() {
    const rows = myPortfolio.map((a, i) => ({ a, i })).sort((x, y) => Number(isCashAsset(x.a)) - Number(isCashAsset(y.a)));
    document.getElementById('rc-sub').textContent = `${getActivePortfolioName()} · เปิด Dime คู่กัน แล้วแก้ช่องที่ไม่ตรง`;
    document.getElementById('rc-head-shares').textContent = `จำนวน${UNIT}คงเหลือ`;
    document.getElementById('rc-head-cost').textContent = `ต้นทุนต่อ${UNIT} (${CUR_SIGN})`;
    document.getElementById('rc-rows').innerHTML = rows.map(({ a, i }) => {
        const cash = isCashAsset(a);
        const px = getPrice(a.name);
        return `<div class="rc-row" data-i="${i}">
            <div class="rc-sym"><b>${escapePfHtml(a.name)}</b><small>${cash ? 'เงินสด' : px > 0 ? fmtPx(px, a) : ''}</small></div>
            <label class="rc-cell"><input type="text" inputmode="decimal" data-f="shares" data-was="${r2(a.shares)}" value="${r2(a.shares).toFixed(2)}" oninput="reconcileInput(this)" aria-label="จำนวน ${escapePfHtml(a.name)}"><span class="rc-was"></span></label>
            ${cash ? '<span class="rc-dash">—</span>' : `<label class="rc-cell"><input type="text" inputmode="decimal" data-f="avgCost" data-was="${r2(a.avgCost)}" value="${r2(a.avgCost).toFixed(2)}" oninput="reconcileInput(this)" aria-label="ต้นทุนต่อหุ้น ${escapePfHtml(a.name)}"><span class="rc-was"></span></label>`}
        </div>`;
    }).join('');
    reconcileSummary();
    document.getElementById('reconcile-overlay').classList.add('open');
}
function closeReconcileSheet(e) {
    if (e && e.target !== document.getElementById('reconcile-overlay')) return;
    document.getElementById('reconcile-overlay').classList.remove('open');
}
function rcValue(inp) {
    const v = parseFloat(String(inp.value).replace(/,/g, '').trim());
    return Number.isFinite(v) && v >= 0 ? r2(v) : null;
}
function reconcileInput(inp) {
    const v = rcValue(inp);
    const was = Number(inp.dataset.was);
    const changed = v != null && v !== was;
    const cell = inp.closest('.rc-cell');
    cell.classList.toggle('chg', changed);
    cell.classList.toggle('bad', v == null);
    cell.querySelector('.rc-was').textContent = v == null ? 'ตัวเลขไม่ถูกต้อง' : changed ? `เดิม ${fmt(was, 2)}` : '';
    reconcileSummary();
}
function reconcileChanges() {
    const out = [];
    document.querySelectorAll('#rc-rows .rc-row').forEach(row => {
        const i = Number(row.dataset.i);
        row.querySelectorAll('input[data-f]').forEach(inp => {
            const v = rcValue(inp);
            if (v != null && v !== Number(inp.dataset.was)) out.push({ i, f: inp.dataset.f, v });
        });
    });
    return out;
}
function reconcileSummary() {
    const ch = reconcileChanges();
    const assets = new Set(ch.map(c => c.i));
    const bad = document.querySelectorAll('#rc-rows .rc-cell.bad').length;
    // ต้นทุนรวมหลังแก้ (ไม่รวมเงินสด)
    let before = 0, after = 0;
    myPortfolio.forEach((a, i) => {
        if (isCashAsset(a)) return;
        const fx = aFx(a) || 1;
        before += (a.shares || 0) * (a.avgCost || 0) * fx;
        const sh = ch.find(c => c.i === i && c.f === 'shares')?.v ?? a.shares ?? 0;
        const ac = ch.find(c => c.i === i && c.f === 'avgCost')?.v ?? a.avgCost ?? 0;
        after += sh * ac * fx;
    });
    const diff = after - before;
    document.getElementById('rc-sum').innerHTML = `<span>${assets.size ? `แก้ไข <b>${assets.size}</b> ตัว · ` : ''}ต้นทุนรวม</span><span><b>${CUR_SIGN}${fmt(after, 2)}</b>${Math.abs(diff) >= 0.005 ? ` <em>(${diff > 0 ? '+' : '−'}${CUR_SIGN}${fmt(Math.abs(diff), 2)})</em>` : ''}</span>`;
    const btn = document.getElementById('rc-save');
    btn.disabled = !assets.size || bad > 0;
    btn.textContent = assets.size ? `บันทึก ${assets.size} รายการ` : 'บันทึก';
}
function saveReconcile() {
    const ch = reconcileChanges();
    if (!ch.length) return closeReconcileSheet();
    ch.forEach(({ i, f, v }) => { if (myPortfolio[i]) myPortfolio[i][f] = v; });
    syncAssetValues();
    persistPortfolio();
    flushCloudSave();
    renderAndCalculate();
    closeReconcileSheet();
    showToast(`อัปเดต ${new Set(ch.map(c => c.i)).size} รายการแล้ว`, 'success');
}

/* ── แจ้งเตือนย้อนหลัง + ส่งซ้ำ ── */
async function openPushLog() {
    document.getElementById('pushlog-overlay').classList.add('open');
    const box = document.getElementById('pushlog-list');
    box.innerHTML = '<p class="pl-empty">กำลังโหลด…</p>';
    try {
        const res = await fetch('/api/push/log', { cache: 'no-store' });
        const { log = [] } = res.ok ? await res.json() : {};
        const dayAgo = Date.now() - 86400000;
        document.getElementById('pushlog-all').disabled = !log.some(x => x.t > dayAgo);
        if (!log.length) { box.innerHTML = '<p class="pl-empty">ยังไม่มีแจ้งเตือนใน 7 วันล่าสุด</p>'; return; }
        box.innerHTML = log.map(x => {
            const d = new Date(x.t);
            const when = d.toDateString() === new Date().toDateString()
                ? d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
                : d.toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
            return `<div class="pl-item">
                <button type="button" class="pl-open" onclick="openPushUrl('${escapePfHtml(x.url || '/')}')">
                    <b>${escapePfHtml(x.title)}</b><small>${escapePfHtml(x.body)}</small><em>${when}</em>
                </button>
                <button type="button" class="pl-resend" title="ส่งเข้ามือถืออีกครั้ง" aria-label="ส่งอีกครั้ง" onclick="resendPush(${x.t}, this)">↻</button>
            </div>`;
        }).join('');
    } catch { box.innerHTML = '<p class="pl-empty">โหลดไม่สำเร็จ</p>'; }
}
function closePushLog(e) {
    if (e && e.target !== document.getElementById('pushlog-overlay')) return;
    document.getElementById('pushlog-overlay').classList.remove('open');
}
function openPushUrl(url) {
    try { window.top.location.href = url; } catch { location.href = url; }
}
async function resendPush(t, btn) {
    if (btn) btn.disabled = true;
    try {
        const res = await fetch('/api/push/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(t ? { t } : {}) });
        const j = await res.json();
        showToast(res.ok && j.sent ? 'ส่งแล้ว · ดูแจ้งเตือนบนมือถือ' : (j.error || 'ไม่มีเครื่องที่รับได้'), res.ok && j.sent ? 'success' : 'error');
    } catch { showToast('ส่งไม่สำเร็จ', 'error'); }
    finally { if (btn) setTimeout(() => { btn.disabled = false; }, 20000); }
}
//#endregion 12-push-reconcile.js

//#region 13-today-hero.js
/* หน้าปรับพอร์ต · การ์ด "วันนี้ทำอะไรดี" · วงเป้า · มาสคอตและเอฟเฟกต์
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */

/* ── ☀️ วันนี้ทำอะไรดี: ชุดเดียวกับหน้า Watchlist (คำนวณที่หน้าหลัก ส่งผ่าน todayPlan:v1) ── */
let todayView = null;
/* ข้อมูลการ์ดวันนี้มาจากหน้าอื่น/เครื่องเก่า → ตรวจรูปแบบก่อนใช้ (เสีย = ไม่แสดง ไม่ให้หน้าล่ม) */
function tdNorm(v) {
    if (!v || typeof v !== 'object') return null;
    const arr = x => (Array.isArray(x) ? x.filter(it => it && typeof it === 'object' && typeof it.id === 'string' && typeof it.symbol === 'string') : []);
    const g = v.glance && typeof v.glance === 'object' ? v.glance : null;
    const next = g?.next && Number.isFinite(g.next.at) && typeof g.next.day === 'string' && typeof g.next.title === 'string' ? g.next : null;
    const movers = Array.isArray(g?.movers) ? g.movers.filter(m => m && typeof m.id === 'string' && typeof m.symbol === 'string' && Number.isFinite(m.pct)) : [];
    return { ...v, buy: arr(v.buy), trim: arr(v.trim), review: arr(v.review), watch: arr(v.watch), hold: Number.isFinite(v.hold) ? v.hold : 0,
        glance: g ? { next, movers, dayPct: Number.isFinite(g.dayPct) ? g.dayPct : null } : null };
}
try { todayView = tdNorm(JSON.parse(localStorage.getItem('todayPlan:v1') || 'null')); } catch { /* ignore */ }
let todayOpen = false;
try { todayOpen = localStorage.getItem('todayOpen2') === '1'; } catch { /* ignore */ }
const tdEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tdMoney = n => '$' + Math.round(n).toLocaleString('en-US');
function tdAssetIndex(id) {
    const [sym, mkt] = String(id).split('::');
    const want = (mkt === 'TH' ? sym + '.BK' : sym).toUpperCase();
    return myPortfolio.findIndex(a => String(a.name).toUpperCase() === want);
}
function todayTap(id, kind, pfId) {
    // เรื่องของพอร์ตอื่น → สลับพอร์ตแล้วเปิดหน้าซื้อขายให้ต่อหลังโหลด
    if (kind !== 'watch' && pfId && pfId !== activePortfolioId && portfolioIndex.list.some(p => p.id === pfId)) {
        try { sessionStorage.setItem('tdOpenAfter', JSON.stringify({ id, kind })); } catch { /* ignore */ }
        switchPortfolio(pfId);
        return;
    }
    const i = kind === 'watch' ? -1 : tdAssetIndex(id);
    if (i >= 0) { openAssetSheet(i, kind === 'review' ? 'settings' : 'trade'); return; }
    try { (window.top || window).location.href = '/?open=' + encodeURIComponent(id); } catch { location.href = '/?open=' + encodeURIComponent(id); }
}
function toggleToday() {
    todayOpen = !todayOpen;
    try { localStorage.setItem('todayOpen2', todayOpen ? '1' : '0'); } catch { /* ignore */ }
    renderTodayCard();
}
/* แถบภาพรวม 3 ช่อง (สูตรเดียวกับหน้า Watchlist: src/lib/today-glance.ts) */
const TD_US_HOLIDAYS = new Set(['2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24']);
function tdNyToMs(date, hm) {
    const [y, m, d] = date.split('-').map(Number), [hh, mm] = hm.split(':').map(Number);
    const guess = Date.UTC(y, m - 1, d, hh, mm);
    const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(guess));
    const g = t => Number(p.find(x => x.type === t)?.value);
    return guess + (guess - Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')));
}
function tdMarketClock(now) {
    const ny = ms => {
        const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(new Date(ms));
        const g = t => p.find(x => x.type === t)?.value || '';
        return { date: `${g('year')}-${g('month')}-${g('day')}`, wd: g('weekday'), min: Number(g('hour')) * 60 + Number(g('minute')) };
    };
    const trading = n => !['Sat', 'Sun'].includes(n.wd) && !TD_US_HOLIDAYS.has(n.date);
    const dur = ms => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? `${m} นาที` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} ชม.`; };
    const n = ny(now);
    if (trading(n) && n.min >= 570 && n.min < 960) return { open: true, label: 'US ปิดอีก', text: dur(tdNyToMs(n.date, '16:00') - now) };
    for (let k = 0; k < 10; k++) {
        const d = ny(now + k * 86400000);
        if (!trading(d) || (k === 0 && d.min >= 570)) continue;
        const at = tdNyToMs(d.date, '09:30');
        if (at <= now) continue;
        const t = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));
        return at - now < 20 * 3600000 ? { open: false, label: 'US เปิดอีก', text: dur(at - now) } : { open: false, label: 'US เปิด', text: `${new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', weekday: 'short' }).format(new Date(at))} ${t}` };
    }
    return { open: false, label: 'US', text: 'ปิด' };
}
function tdRelDay(iso, now) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(now));
    const d = Math.round((Date.parse(iso) - Date.parse(today)) / 86400000);
    if (d <= 0) return 'วันนี้';
    if (d === 1) return 'พรุ่งนี้';
    return ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'][new Date(iso + 'T00:00:00Z').getUTCDay()];
}
function tdGlanceHtml(v) {
    const now = Date.now(), mk = tdMarketClock(now);
    const nx = v.glance?.next && v.glance.next.at > now - 3600000 ? v.glance.next : null;
    const mv = v.glance?.movers?.[0] || null;
    const go = url => `try{(window.top||window).location.href='${url}'}catch(e){location.href='${url}'}`;
    return `<div class="td-glance">
        <div class="tg-tile${mk.open ? ' on' : ''}"><small><i class="tg-dot"></i>${mk.label}</small><b>${mk.text}</b></div>
        ${nx ? `<button type="button" class="tg-tile" onclick="${go('/screener')}"><small>📅 ${tdRelDay(nx.day, now)}${nx.time ? ' ' + nx.time : ''}</small><b>${tdEsc(nx.title)}</b></button>`
             : ''}
        ${mv ? `<button type="button" class="tg-tile" onclick="todayTap('${tdEsc(mv.id)}','watch')"><small>🔥</small><b>${tdEsc(mv.symbol)} <span class="${mv.pct >= 0 ? 'up' : 'down'}">${mv.pct >= 0 ? '+' : ''}${mv.pct.toFixed(1)}%</span></b></button>`
             : ''}
    </div>`;
}
setInterval(() => { if (todayView && !document.hidden) renderTodayCard(); }, 60000);

let todaySel = null;
const TD_VERB = { buy: 'ซื้อ', trim: 'ลด', review: 'ทบทวน', watch: 'จับตา' };
function todayPick(key) { todaySel = todaySel === key ? null : key; renderTodayCard(); }
/* รูปแพะ: เก็บในเครื่องถาวร · เปลี่ยนรูปเมื่อไรให้เพิ่มเลขเวอร์ชันนี้ (ทั้งที่นี่และ src/lib/mascot.ts) */
var MASCOT_V = 3;   // var: ใช้ได้แม้ถูกเรียกก่อนบรรทัดนี้ (ตอนเรนเดอร์ครั้งแรก)
function mascotSrc(m) { return `/mascot/${m}.webp?v=${MASCOT_V || 3}`; }

function renderTodayCard() {
    const el = document.getElementById('today-card');
    if (!el) return;
    const v = todayView;
    if (!v) { el.hidden = true; return; }
    const acts = v.buy.length + v.trim.length + v.review.length;
    const items = [...v.buy.map(it => ({ it, kind: 'buy' })), ...v.trim.map(it => ({ it, kind: 'trim' })), ...v.review.map(it => ({ it, kind: 'review' })), ...v.watch.map(it => ({ it, kind: 'watch' }))];
    const keyOf = (kind, it) => `${kind}:${it.pf?.id || ''}:${it.id}`;
    const multi = new Set(items.map(x => x.it.pf?.id).filter(Boolean)).size > 1;
    const cur = items.find(x => keyOf(x.kind, x.it) === todaySel) || null;
    const chips = items.map(({ it, kind }) => {
        const key = keyOf(kind, it);
        return `<button type="button" class="tq tq-${kind}${todaySel === key ? ' on' : ''}" aria-expanded="${todaySel === key}" onclick="todayPick('${tdEsc(key)}')"><b>${TD_VERB[kind]}</b>${tdEsc(it.symbol)}${multi && it.pf ? `<small class="tq-pf">${tdEsc(it.pf.name)}</small>` : ''}${it.amount > 0 && kind !== 'watch' ? `<em>~${tdMoney(it.amount)}</em>` : ''}</button>`;
    }).join('');
    let detail = '';
    if (cur) {
        const it = cur.it, k = cur.kind;
        const amt = it.amount > 0 && k !== 'watch' ? `<p>${k === 'trim' ? 'ลดลงราว' : 'เติมราว'} <b>${tdMoney(it.amount)}</b> ให้กลับเข้าเป้า</p>` : '';
        const tr = k === 'buy' && Array.isArray(it.tranches) && it.tranches.length ? `<p class="td-tr">${it.tranches.map(t => `ไม้${t.n} ${t.now ? 'ซื้อเลย' : '≤' + t.price.toFixed(2)} (${tdMoney(t.amount)})`).join(' · ')}</p>` : '';
        const other = it.pf && it.pf.id !== activePortfolioId;
        const goLabel = k === 'watch' ? `เปิด ${tdEsc(it.symbol)} →` : other ? `ไปพอร์ต ${tdEsc(it.pf.name)} →` : tdAssetIndex(it.id) < 0 ? `เปิด ${tdEsc(it.symbol)} →` : (k === 'review' ? 'ตั้งค่า →' : 'ซื้อ/ขาย →');
        const pfLine = it.pf ? `<p class="td-pf">พอร์ต ${tdEsc(it.pf.name)}${other ? ' (ไม่ใช่พอร์ตที่เปิดอยู่)' : ''}</p>` : '';
        detail = `<div class="td-detail tq-${k}-d"><p><b>${tdEsc(it.symbol)}</b> · ${tdEsc(it.why)}</p>${pfLine}${amt}${tr}<button type="button" class="td-go" onclick="todayTap('${tdEsc(it.id)}','${k}','${tdEsc(it.pf?.id || '')}')">${goLabel}</button></div>`;
    }
    el.innerHTML = `
        <div class="td-head">
            <span class="td-title">☀️ วันนี้ทำอะไรดี${acts ? `<i class="td-count" aria-label="${acts} เรื่องน่าทำ">${acts}</i>` : ''}</span>
            <small>${acts ? `${acts} เรื่องน่าทำ · แตะเพื่อดูรายละเอียด` : `✅ พอร์ตอยู่ในแผน · ไม่ต้องทำอะไร · ถือ ${v.hold} ตัว`}</small>
        </div>
        ${items.length ? `<div class="td-quick">${chips}</div>` : ''}
        ${detail}
        ${tdGlanceHtml(v)}`;
    el.classList.toggle('has-acts', !!acts);
    el.hidden = false;
}
function setTodayView(v) { todayView = tdNorm(v); renderTodayCard(); }
try { new BroadcastChannel('investpui-today').onmessage = e => setTodayView(e.data); } catch { /* ignore */ }
window.addEventListener('storage', e => {
    if (e.key === 'todayPlan:v1') { try { setTodayView(JSON.parse(e.newValue || 'null')); } catch { /* ignore */ } }
    else if (e.key === 'todayOpen2') { todayOpen = e.newValue === '1'; renderTodayCard(); }
});
document.addEventListener('DOMContentLoaded', renderTodayCard);
// เปิดหน้าซื้อขายต่อ หลังสลับพอร์ตจากการ์ดวันนี้
setTimeout(() => {
    try {
        const p = JSON.parse(sessionStorage.getItem('tdOpenAfter') || 'null');
        if (!p) return;
        sessionStorage.removeItem('tdOpenAfter');
        if (tdAssetIndex(p.id) >= 0) todayTap(p.id, p.kind);
    } catch { /* ignore */ }
}, 900);
if (document.readyState !== 'loading') setTimeout(renderTodayCard, 0);

/* วงแหวนเป้าสัดส่วนรวม (มือถือ) · ครบ 100 = เขียว */
function renderTargetRing(total) {
    const el = document.getElementById('target-ring');
    if (!el) return;
    const ok = Math.abs(total - 100) <= 0.005, C = 2 * Math.PI * 26, f = Math.max(0, Math.min(total, 100)) / 100;
    el.className = 'hero-ring ' + (ok ? 'ok' : 'warn');
    el.innerHTML = `<svg viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="26" class="rg-bg"/><circle cx="30" cy="30" r="26" class="rg-fg" stroke-dasharray="${(C * f).toFixed(1)} ${C.toFixed(1)}"/></svg><b>${fmt(total, Number.isInteger(Math.round(total * 100) / 100) ? 0 : 1)}</b><small>% เป้า</small>`;
    el.hidden = false;
}


/* ── เอฟเฟกต์ในการ์ดมูลค่าพอร์ต (canvas) ─────────────────────────
 * ขึ้น: ดาวตกพุ่งเป็นสาย + ดาวระยิบ + ประกายไฟท้ายจรวด
 * ลง:  ฝนตกเฉียง (ไกล/ใกล้ต่างความเร็ว) + น้ำกระเซ็นเป็นวงบนแอ่งน้ำ
 * นิ่ง: ไอกาแฟลอยขึ้นจากแก้ว ม้วนตัวแล้วจางหาย
 * หยุดเองเมื่อซ่อนหน้า/สลับแท็บ · ปิดถ้าเครื่องตั้งลดการเคลื่อนไหว */
var heroFx = (() => {   // var: updateDayChange อาจถูกเรียกก่อนบรรทัดนี้ตอนเรนเดอร์ครั้งแรก
    const cv = document.getElementById('hero-canvas');
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!cv || reduce) return { set() {} };
    const ctx = cv.getContext('2d');
    let mood = null, raf = 0, last = 0, W = 0, H = 0, dpr = 1;
    let parts = [], stars = [], spawnT = 0;
    const rnd = (a, b) => a + Math.random() * (b - a);
    function size() {
        const r = cv.getBoundingClientRect();
        dpr = Math.min(2, window.devicePixelRatio || 1);
        W = r.width; H = r.height;
        cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    // ตำแหน่งบนตัวแพะ (สัดส่วนของรูป) → พิกัดใน canvas
    function onMascot(fx, fy) {
        const m = document.getElementById('hero-mascot');
        if (!m || m.hidden) return null;
        const a = m.getBoundingClientRect(), c = cv.getBoundingClientRect();
        return { x: a.left - c.left + a.width * fx, y: a.top - c.top + a.height * fy, w: a.width, h: a.height, l: a.left - c.left, t: a.top - c.top };
    }
    function reset() {
        parts = []; spawnT = 0;
        stars = Array.from({ length: 22 }, () => ({ x: rnd(.42, 1) * W, y: rnd(0, .8) * H, r: rnd(.5, 1.5), p: rnd(0, 6.28), s: rnd(1.5, 3.5) }));
        if (mood === 'down') for (let i = 0; i < 48; i++) parts.push(drop(true));
    }
    function drop(anyY) {
        const z = Math.random();               // 0 = ไกล · 1 = ใกล้
        return { k: 'rain', x: rnd(.35, 1.08) * W, y: anyY ? rnd(-H, H) : rnd(-40, -5), vy: 420 + z * 420, vx: -40 - z * 40, len: 6 + z * 11, a: .1 + z * .25, w: .5 + z * .6, z };
    }
    function step(dt, t) {
        ctx.clearRect(0, 0, W, H);
        if (mood === 'up') {
            // ดาวระยิบ
            for (const s of stars) {
                const a = .25 + .75 * Math.max(0, Math.sin(t * s.s + s.p));
                ctx.fillStyle = `rgba(255,247,214,${a * .9})`;
                ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill();
            }
            // ดาวตก
            spawnT -= dt;
            if (spawnT <= 0) {
                spawnT = rnd(.35, 1.1);
                const sp = rnd(520, 820), ang = rnd(2.45, 2.75);   // พุ่งลงซ้าย
                parts.push({ k: 'shoot', x: rnd(.55, 1.1) * W, y: rnd(-20, .35 * H), vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 0, max: rnd(.55, .9), len: rnd(50, 110) });
            }
            // ประกายท้ายจรวด
            const fl = onMascot(.56, .93);
            if (fl && Math.random() < dt * 40) parts.push({ k: 'spark', x: fl.x + rnd(-8, 8), y: fl.y + rnd(-6, 6), vx: rnd(-70, -10), vy: rnd(30, 110), life: 0, max: rnd(.3, .7), r: rnd(.8, 2) });
        } else if (mood === 'down') {
            const pd = onMascot(.5, .9);
            for (const d of parts) if (d.k === 'rain') {
                d.x += d.vx * dt; d.y += d.vy * dt;
                // ตกถึงแอ่งน้ำ → กระเซ็น
                if (pd && d.z > .7 && d.y > pd.y + rnd(-6, 10) && d.x > pd.l + pd.w * .05 && d.x < pd.l + pd.w * .98) {
                    parts.push({ k: 'ring', x: d.x, y: d.y, life: 0, max: rnd(.35, .6), r: rnd(5, 9) });
                    for (let i = 0; i < 2; i++) parts.push({ k: 'splash', x: d.x, y: d.y, vx: rnd(-40, 40), vy: rnd(-90, -40), life: 0, max: .35 });
                    Object.assign(d, drop(false));
                } else if (d.y > H + 20) Object.assign(d, drop(false));
            }
        } else if (mood === 'flat') {
            const cup = onMascot(.405, .505);
            spawnT -= dt;
            if (cup && spawnT <= 0) {
                spawnT = .09;
                parts.push({ k: 'steam', x: cup.x + rnd(-5, 5), y: cup.y, vy: rnd(-26, -18), ph: rnd(0, 6.28), life: 0, max: rnd(2.2, 3.2), r: rnd(2.5, 4) });
            }
        }
        // วาด/อัปเดตอนุภาค
        const keep = [];
        for (const p of parts) {
            if (p.k === 'rain') {
                ctx.strokeStyle = `rgba(186,214,255,${p.a})`; ctx.lineWidth = p.w; ctx.lineCap = 'round';
                ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * p.len / p.vy, p.y - p.len); ctx.stroke();
                keep.push(p); continue;
            }
            p.life += dt; if (p.life > p.max) continue;
            const k = p.life / p.max;
            if (p.k === 'shoot') {
                p.x += p.vx * dt; p.y += p.vy * dt;
                const n = Math.hypot(p.vx, p.vy), tx = p.x - p.vx / n * p.len, ty = p.y - p.vy / n * p.len;
                const g = ctx.createLinearGradient(p.x, p.y, tx, ty);
                const a = k < .15 ? k / .15 : 1 - (k - .15) / .85;
                g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(.3, `rgba(253,230,138,${a * .6})`); g.addColorStop(1, 'rgba(253,230,138,0)');
                ctx.strokeStyle = g; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
                ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(tx, ty); ctx.stroke();
                ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.beginPath(); ctx.arc(p.x, p.y, 1.6, 0, 6.283); ctx.fill();
            } else if (p.k === 'spark') {
                p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 60 * dt;
                ctx.fillStyle = `rgba(253,${Math.round(186 - 80 * k)},${Math.round(116 - 90 * k)},${1 - k})`;
                ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1 - k * .5), 0, 6.283); ctx.fill();
            } else if (p.k === 'ring') {
                ctx.strokeStyle = `rgba(200,225,255,${.7 * (1 - k)})`; ctx.lineWidth = 1;
                ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r * (.3 + k * 1.4), p.r * (.1 + k * .45), 0, 0, 6.283); ctx.stroke();
            } else if (p.k === 'splash') {
                p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt;
                ctx.fillStyle = `rgba(210,230,255,${.8 * (1 - k)})`; ctx.beginPath(); ctx.arc(p.x, p.y, 1, 0, 6.283); ctx.fill();
            } else if (p.k === 'steam') {
                p.y += p.vy * dt;
                const sway = Math.sin(p.life * 2.2 + p.ph) * (4 + k * 10);
                const r = p.r + k * 11, a = (k < .12 ? k / .12 : 1 - (k - .12) / .88) * .42;
                const g = ctx.createRadialGradient(p.x + sway, p.y, 0, p.x + sway, p.y, r);
                g.addColorStop(0, `rgba(245,245,250,${a})`); g.addColorStop(.55, `rgba(235,235,242,${a * .45})`); g.addColorStop(1, 'rgba(235,235,242,0)');
                ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x + sway, p.y, r, 0, 6.283); ctx.fill();
            }
            keep.push(p);
        }
        parts = keep;
    }
    function loop(ts) {
        raf = requestAnimationFrame(loop);
        if (document.hidden || (typeof rbShown !== 'undefined' && !rbShown)) { last = ts; return; }
        const dt = Math.min(.05, (ts - (last || ts)) / 1000); last = ts;
        step(dt, ts / 1000);
    }
    new ResizeObserver(() => { size(); reset(); }).observe(cv);
    return {
        set(m) {
            if (m === mood) return;
            mood = m; size(); reset();
            if (!raf) raf = requestAnimationFrame(loop);
        },
    };
})();


/* แพะขึ้นทันทีตอนเปิดหน้า: โหลดรูปทั้ง 3 ไว้ก่อน + ใช้อารมณ์ครั้งล่าสุดของพอร์ตนี้ระหว่างรอราคา */
(function warmMascot() {
    for (const m of ['up', 'down', 'flat']) { const i = new Image(); i.decoding = 'async'; i.src = mascotSrc(m); }
    const mascot = document.getElementById('hero-mascot');
    if (!mascot) return;
    if (mascot.dataset.mood) { heroFx.set(mascot.dataset.mood); return; }   // เรนเดอร์ไปก่อน heroFx พร้อม → เริ่มเอฟเฟกต์ตอนนี้
    let mood = null;
    try { mood = localStorage.getItem('heroMood:' + activePortfolioId); } catch { /* ignore */ }
    if (!mood) return;
    mascot.dataset.mood = mood; mascot.src = mascotSrc(mood); mascot.hidden = false;
    const hero = mascot.closest('.hero'); if (hero) hero.dataset.mood = mood;
    heroFx.set(mood);
})();

// ประเภทพอร์ตถูกปรับอัตโนมัติ → บันทึกขึ้นคลาวด์ให้เครื่องอื่นตรงกัน
setTimeout(() => { if (window.__pfTypeAutoFixed) savePortfolioIndexToCloud().catch(() => {}); }, 4000);
//#endregion 13-today-hero.js
