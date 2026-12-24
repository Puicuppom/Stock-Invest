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
    if (!(usdThbMid > 0) && fxSaved > 0) {
        usdThbMid = fxSaved;
        applyFxMode();
        // หน้าแรกเพิ่งดึงเรทมาพร้อมราคา (ภายใน 5 นาที) → ไม่ต้องดึงซ้ำ
        let at = 0;
        try { at = Number(localStorage.getItem('fxMidAt:v1')) || 0; } catch { /* ignore */ }
        if (Date.now() - at < 300000) fxAt = at;
    }
    updateCurrencyButton();
    updateFxModeButtons();
    renderPortfolioSwitcher();
    renderAndCalculate();
    // เปิดหน้า: ราคาสดชุดแรกมาถึง → แจ้งเป็นป๊อปอัปครั้งเดียว
    fetchPrices(true).then(r => {
        if (!r || r.busy || !r.total) return;
        const time = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
        // แจ้งเฉพาะตอนดึงไม่สำเร็จ (สำเร็จ = เงียบ ไม่ให้รู้สึกว่าโหลดใหม่ทุกครั้งที่เปิด)
        if (r.failed === r.total) showToast(`อัปเดตราคาไม่สำเร็จ · ใช้ราคาล่าสุดที่จำไว้ (${time})`, 'error');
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
