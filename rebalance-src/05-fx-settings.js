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
