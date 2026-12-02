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
