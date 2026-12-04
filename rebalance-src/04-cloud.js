/* หน้าปรับพอร์ต · ซิงค์คลาวด์ (Supabase) · ซ่อมข้อมูลพอร์ต
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */

/* ── Supabase cloud sync ──
 * ล็อกอินที่หน้าหลัก (บัญชีเดียวกับลงทุนแมน) · เซสชันเก็บในคีย์มาตรฐานของ supabase-js โดเมนเดียวกัน
 * → client ตัวนี้ใช้เซสชันนั้นอัตโนมัติ (RLS ให้อ่าน/เขียนเฉพาะแถวของเจ้าของ) */
const sb = SUPABASE_URL && SUPABASE_ANON_KEY && SYNC_KEY
    ? window.supabase?.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;
/* แนบโทเคนล็อกอินให้คำขอ API ข้อมูลส่วนตัว (แจ้งเตือน ฯลฯ ตรวจสิทธิ์จากโทเคนนี้) */
(() => {
    if (!sb) return;
    const orig = window.fetch.bind(window);
    window.fetch = async (input, init) => {
        try {
            const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
            // เฉพาะ API ข้อมูลส่วนตัว (ตรงกับ PRIVATE_API ใน src/lib/supabase-browser.ts) · API ราคา/NAV ไม่แนบ → ใช้แคช CDN ได้
            if (u.origin === location.origin && /^\/api\/(cron|health|history|me|portfolio-summary|push|watchlist)(\/|$)/.test(u.pathname)) {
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
            tiersDone: a.tiersDone || [false, false, false],
            ...(a.navManual ? { navManual: a.navManual } : {})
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
            tiersDone: a.tiersDone || [false, false, false],
            ...(a.navManual ? { navManual: a.navManual } : {})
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
