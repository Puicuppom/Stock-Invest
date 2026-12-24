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
    // หัวชัดเจน: แผนซื้อขาย + ที่มา (ปรับสัดส่วน / ทำกำไร)
    const kind = action?.kind === 'profit' ? 'ทำกำไร' : 'ปรับสัดส่วน';
    const text = action?.cls === 'hold' ? `${action.text} · ไม่ต้องซื้อขาย` : action.text;
    // บรรทัดหลัก = ซื้อ/ขาย $ · บรรทัดรอง = จำนวนหุ้น (เหมือนกล่องเป้า: ราคา / ถ้าถึง)
    const [main, sub] = String(text).split(' · ');
    return `<div class="advice-item rb"><span class="plan-head">⚖ แผนซื้อขาย <em class="plan-kind">${kind}</em></span><span class="advice-text ${action.cls}">${main}</span>${sub ? `<span class="advice-sub">${sub}</span>` : ''}</div>`;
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
    const pc = priceCache[asset.name];
    const all = pc?.srAll?.[getSrMode()];
    const sr = pc?.srLevels?.[getSrMode()];
    if (!all && !sr) return { loading: !pc, buy: null, sell: null, stop: null };
    const fv = getStockData(asset.name).fairValue?.analystTarget || null;
    const price = getPrice(asset.name);
    const near = lv => lv && price > 0 && Math.abs(price - lv.price) / lv.price <= 0.01;
    // กติกาเดียวกับหน้าวิเคราะห์: แนวรับใต้ราคาสดที่ใกล้สุด = ซื้อ · แนวต้านเหนือราคาที่ใกล้สุด = ขาย · ตัดขาดทุน = ใต้แนวรับ 1 ATR
    let support = null, resistance = null;
    if (all && price > 0) {
        const s = all.filter(l => l.k === 's' && l.p < price).sort((a, b) => b.p - a.p)[0];
        const r = all.filter(l => l.k === 'r' && l.p > price).sort((a, b) => a.p - b.p)[0];
        support = s ? { price: s.p, label: s.l } : null;
        resistance = r ? { price: r.p, label: r.l } : null;
    } else if (sr) { support = sr.support; resistance = sr.resistance; }
    const atr = pc?.atr;
    const stop = support ? { price: atr > 0 ? Math.max(support.price - atr, support.price * 0.5) : support.price * 0.985 } : null;
    return {
        buy: support ? { ...support, aboveFv: fv > 0 && support.price > fv, near: near(support) } : null,
        sell: resistance ? { ...resistance, near: near(resistance) } : null,
        stop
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
    return tile('lv-buy', 'ซื้อ', lv.buy, 'ใกล้แล้ว') + tile('lv-sell', 'ขาย', lv.sell, 'ใกล้แล้ว') + tile('lv-stop', 'ตัดขาดทุน', lv.stop, '');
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
    // NAV เก่ากว่า 4 วัน (เผื่อเสาร์-อาทิตย์/วันหยุด) = แหล่งข้อมูลประกาศช้า → เตือนว่าอาจไม่ตรงแอปธนาคาร
    const navAge = pc.navDate ? Math.round((Date.now() + 7 * 3600_000 - Date.parse(pc.navDate)) / 86400_000) : 0;
    const navStale = pc.manual ? ` <span class="nav-manual">✍ กรอกเอง</span>`
        : navAge > 4 ? ` <span class="nav-stale" title="แหล่งข้อมูล NAV ยังไม่อัปเดต อาจไม่ตรงกับแอปธนาคาร">❗ ค้าง ${navAge} วัน</span>` : '';
    // ชื่อกองใส่ใน onclick: ส่งเป็นสตริง JSON แล้ว escape สำหรับแอตทริบิวต์ (กันชื่อมี ' หรือ ")
    const nameJs = escapePfHtml(JSON.stringify(String(asset.name)));
    const navEdit = isFundAsset(asset) && (pc.manual || navAge > 1 || pc.error)
        ? ` <button type="button" class="nav-edit" onclick="editManualNav(event, ${nameJs})">${pc.manual ? 'แก้ NAV' : 'กรอก NAV เอง'}</button>` : '';
    const navSub = pc.navDate ? `<small class="dt-sub">${new Date(pc.navDate).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}${navStale}${Number.isFinite(pc.changePercent) ? ` · <span class="${pc.changePercent >= 0 ? 'gain' : 'loss'}">${pc.changePercent >= 0 ? '+' : ''}${fmt(pc.changePercent, 2)}%</span>` : ''}${navEdit}</small>` : (navEdit ? `<small class="dt-sub">${navEdit}</small>` : '');
    const px = n => fmtPx(n, asset);
    // ราคาแบบหน้า Watchlist: ราคา + ป้าย % ของวันในบรรทัดเดียว · บรรทัดล่าง = ราคานอกเวลา (ตัวเล็ก)
    const dayPct = pc?.changePercent;
    const fundA = isFundAsset(asset);
    const pill = !fundA && Number.isFinite(dayPct) ? ` <i class="dt-pill ${dayPct >= 0 ? 'gain' : 'loss'}">${dayPct >= 0 ? '+' : ''}${fmt(dayPct, 2)}%</i>` : '';
    const ext = pc?.ext;
    const extSub = !fundA && ext && ext.price > 0
        ? `<small class="dt-sub dt-ext ${ext.changePercent >= 0 ? 'gain' : 'loss'}">${extIco(ext.session)} ${px(ext.price)} ${ext.changePercent >= 0 ? '+' : ''}${fmt(ext.changePercent || 0, 2)}%</small>` : '';
    return cell(fundA ? 'NAV' : 'ราคา', price > 0 ? px(price) + pill : (pc.error ? 'ไม่พบ' : '…'), navSub || extSub)
        + cell('ทุน', asset.avgCost > 0 ? px(asset.avgCost) : '—')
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
    // สีกลุ่มสินทรัพย์ (จุด/ขีด/วงรอบโลโก้) เอาออกแล้ว พร้อมการ์ดสัดส่วนสินทรัพย์
    // แถวย่อ: ทศนิยม 1 ตำแหน่ง ให้มีที่วางคะแนนข้างชื่อ (ค่าละเอียดอยู่ในแถวที่กางออก)
    const p1 = n => (n || 0).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
    return `<span title="${fmtPct(curPct)} / เป้า ${fmtPct(asset.target || 0)}">${p1(curPct)} <span class="cr-target">/ ${p1(asset.target || 0)}</span></span>`;
}

/* คอลัมน์สัดส่วน (เห็นบนคอม): แถบตอนนี้ + ขีดเป้า */
/** @param {Asset} asset */
function crAllocHtml(asset, curPct) {
    const color = 'var(--ui-accent)';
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
    return `<small class="cr-ext ${up ? 'gain' : 'loss'}" title="ราคา${(EXT_LABEL[e.session] || EXT_LABEL.post)[1]}">${extIco(e.session)} ${fmtPx(e.price, asset)} <i class="cr-chg">${up ? '+' : ''}${fmt(e.changePercent, 2)}%</i>${amt ? `<em class="cr-amt"> (${up ? '+' : '−'}${fmtUsd(Math.abs(amt))})</em>` : ''}</small>`;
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
/* คอลัมน์ราคา (คอม): ราคาปกติ + ป้าย % ของวัน · บรรทัดเล็กล่าง = ราคาก่อนเปิด/หลังปิด + % (ถ้ามี) */
/** @param {Asset} asset */
function crPriceHtml(asset) {
    if (isCashAsset(asset)) return '';
    const pc = priceCache[asset.name] || /** @type {PriceEntry} */ ({});
    const e = pc.ext && pc.ext.price > 0 && Number.isFinite(pc.ext.changePercent) ? pc.ext : null;
    const price = getPrice(asset.name);
    const pct = pc.changePercent;
    const pxText = price > 0 ? fmtPx(price, asset) : (pc.error ? 'ไม่พบ' : '…');
    const dayTip = isFundAsset(asset) ? 'NAV เทียบวันก่อน' : pc.marketState === 'REGULAR' ? 'วันนี้' : 'ปิดล่าสุด';
    const pill = Number.isFinite(pct) ? `<em class="cr-ppill ${pct >= 0 ? 'gain' : 'loss'}" title="${dayTip}">${pct >= 0 ? '+' : ''}${fmt(pct, 2)}%</em>` : '';
    const ext = e ? `<small class="cr-pchg ${e.changePercent >= 0 ? 'gain' : 'loss'}"><i class="cr-xico" title="${(EXT_LABEL[e.session] || EXT_LABEL.post)[1]}">${extIco(e.session)}</i><b class="cr-xpx">${fmtPx(e.price, asset)}</b>${e.changePercent >= 0 ? '+' : ''}${fmt(e.changePercent, 2)}%</small>` : '';
    return `<span class="cr-pline"><b>${pxText}</b>${pill}</span>${ext}`;
}
/** @param {Asset} asset */
function timeLineHtml(asset) {
    // ก่อนเปิด/หลังปิด: โชว์ราคาปิดของวันก่อน แล้วตามด้วยราคานอกเวลา (เหมือนหน้าวิเคราะห์)
    const ext = extLineHtml(asset);
    return ext ? dayLineHtml(asset) + ext : dayLineHtml(asset);
}

/* เปลี่ยนแปลงของวัน (ราคาปกติ): ตลาดเปิดอยู่ = วันนี้ · ปิดแล้ว = วันทำการล่าสุด
 * พอร์ตกองทุน = NAV ล่าสุดเทียบวันก่อน */
/** @param {Asset} asset */
function dayLineHtml(asset) {
    if (isThbCash(asset)) return `<small class="cr-ext cr-day" title="เงินสดบาท · มูลค่าคิดเป็น USD ตามเรต ${fxRateNow().toFixed(2)}"><span>฿${fmt(asset.shares || 0, 2)}</span></small>`;
    if (isCashAsset(asset)) return '';
    const pc = priceCache[asset.name];
    const pct = pc?.changePercent;
    const fundA = isFundAsset(asset);
    const navDate = fundA ? navDateChip(pc) : '';
    if (!Number.isFinite(pct)) {
        // กองทุนที่ไม่มี % เปลี่ยน (เช่น NAV กรอกเอง) ยังบอกราคาและวันที่ของ NAV · วันที่ขึ้นก่อน (จอแคบตัดท้ายได้ แต่วันที่ต้องเห็น)
        const px = fundA ? getPrice(asset.name) : 0;
        return px > 0 ? `<small class="cr-ext cr-day">${navDate} <span>NAV</span> ${fmtPx(px, asset)}</small>` : '';
    }
    const up = pct >= 0;
    const value = asset.value || 0;
    const amt = value > 0 ? value - value / (1 + pct / 100) : 0;
    const open = pc.marketState === 'REGULAR';
    const label = fundA ? 'NAV' : open ? 'วันนี้' : 'ปิดล่าสุด';
    const title = fundA ? `NAV ล่าสุด${pc.navDate ? ` (${pc.navDate})` : ''} เทียบวันก่อน` : open ? 'เปลี่ยนแปลงวันนี้ (ตลาดเปิดอยู่)' : 'เปลี่ยนแปลงของวันทำการล่าสุด';
    const px = getPrice(asset.name);
    const pxText = px > 0 ? `${fmtPx(px, asset)} ` : '';
    return `<small class="cr-ext cr-day ${up ? 'gain' : 'loss'}" title="${title}">${navDate ? `${navDate} ` : ''}<span>${label}</span> ${pxText}<i class="cr-chg">${up ? '+' : ''}${fmt(pct, 2)}%</i>${amt ? `<em class="cr-amt"> (${up ? '+' : '−'}${fmtUsd(Math.abs(amt))})</em>` : ''}</small>`;
}
/** วันที่ของ NAV แบบสั้น (วว/ดด/ปป พ.ศ.) · เก่ากว่า 4 วัน = ❗ สีส้ม (แหล่งข้อมูลยังไม่อัปเดต) · กรอกเอง = ✍
 * @param {PriceEntry | undefined} pc */
function navDateChip(pc) {
    if (!pc?.navDate) return '';
    const [y, m, d] = pc.navDate.split('-').map(Number);
    const txt = `${d}/${m}/${String(y + 543).slice(-2)}`;
    const age = Math.round((Date.now() + 7 * 3600_000 - Date.parse(pc.navDate)) / 86400_000);
    if (pc.manual) return `<b class="nav-date is-manual" title="NAV กรอกเองจากแอปธนาคาร">✍ ${txt}</b>`;
    if (age > 4) return `<b class="nav-date is-stale" title="NAV ล่าสุดของวันที่ ${txt} · แหล่งข้อมูลยังไม่อัปเดต อาจไม่ตรงกับแอปธนาคาร">❗ ${txt}</b>`;
    return `<b class="nav-date">${txt}</b>`;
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
        try { _wlSigCache = { at: Date.now(), map: JSON.parse(localStorage.getItem('wlSignals:v2') || '{}') || {} }; }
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
                ${act}
            </div>
            <div class="cr-alloc">${crAllocHtml(asset, curPct)}</div>
            <div class="cr-price">${crPriceHtml(asset)}</div>
            <div class="cr-value">${crValueHtml(asset)}</div>
            <div class="cr-profit">${profitHtml}</div>
        </div>
        </div>
        ${isCashAsset(asset) ? '' : `<div class="dt-pin">${pinStripHtml(asset)}</div>`}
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
const EXT_LABEL = { pre: ['ก่อนเปิด', 'ก่อนตลาดเปิด'], post: ['หลังปิด', 'หลังตลาดปิด'], night: ['กลางคืน', 'รอบซื้อขายกลางคืน'] };
function extIco(session) {
    const [short, long] = EXT_LABEL[session] || EXT_LABEL.post;
    const d = session === 'pre' ? '<path d="M17 18a5 5 0 0 0-10 0"/><path d="M12 2v5M4.2 10.2l1.4 1.4M1 18h2M21 18h2M18.4 11.6l1.4-1.4M23 22H1M8 6l4-4 4 4"/>'
        : session === 'night' ? '<path d="M10 4a7 7 0 0 0 10 10 8 8 0 1 1-10-10z"/><path d="M18 2v4M16 4h4"/>'
        : '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>';
    return `<svg class="ext-ico" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="${short}"><title>${long}</title>${d}</svg>`;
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
        // เล่นเอฟเฟ็คขยายเฉพาะตอนผู้ใช้กด (ไม่เล่นซ้ำตอนรายการวาดใหม่)
        if (openRows.has(name)) { card.classList.add('fx-open'); setTimeout(() => card.classList.remove('fx-open'), 500); }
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
    // เปิดหน้าครั้งแรก: แถวค่อยๆ ไหลขึ้นทีละแถว (ครั้งเดียว ไม่เล่นซ้ำตอนราคาอัปเดต)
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
    if (rowFxT0) applyRowFx();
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
        if (key === 'rows') { startRowFx(); return; }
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

/* มือถือ: แถบบาง 1 บรรทัดใต้แถว · ราคา ±%วัน · นอกเวลา ±% · ทุน · หุ้น */
/** @param {Asset} asset */
function pinStripHtml(asset) {
    const pc = priceCache[asset.name] || /** @type {PriceEntry} */ ({});
    const px = n => fmtPx(n, asset);
    const price = getPrice(asset.name);
    const pct = pc.changePercent;
    const sg = n => (n >= 0 ? '+' : '') + fmt(n, 2) + '%';
    const fundA = isFundAsset(asset);
    const e = !fundA && pc.ext && pc.ext.price > 0 && Number.isFinite(pc.ext.changePercent) ? pc.ext : null;
    const parts = [];
    parts.push(`<b class="ps-px">${price > 0 ? px(price) : (pc.error ? 'ไม่พบ' : '…')}</b>`
        + (Number.isFinite(pct) ? `<em class="ps-pill ${pct >= 0 ? 'gain' : 'loss'}">${sg(pct)}</em>` : '')
        + (fundA ? navDateChip(pc) : ''));
    if (e) parts.push(`<span class="ps-ext ${e.changePercent >= 0 ? 'gain' : 'loss'}" title="ราคา${(EXT_LABEL[e.session] || EXT_LABEL.post)[1]}">${extIco(e.session)} ${fmt(e.price, 2)} ${sg(e.changePercent)}</span>`);
    const own = `<span class="ps-i ps-own"><span class="ps-k">ทุน</span> ${asset.avgCost > 0 ? fmt(asset.avgCost, 2) : '—'}<i class="ps-dot">·</i>${(asset.shares || 0) > 0 ? fmtShares(asset.shares) : '—'} <span class="ps-k">${aUnit(asset)}</span></span>`;
    return `<div class="pin-strip">${parts.map(x => `<span class="ps-i">${x}</span>`).join('')}${own}</div>`;
}

/* เอฟเฟ็คแถว (แบบเดียวกับหน้าวิเคราะห์): แถวไหลขึ้นไล่กัน + ไอคอนสัญญาณเด้ง
   รายการถูกวาดใหม่ระหว่างเล่น → ใช้ delay ติดลบตามเวลาที่ผ่านไป ให้เล่นต่อเนื่อง ไม่เริ่มใหม่ (ไม่กระพริบ) */
let rowFxT0 = 0;
const ROW_FX_MS = 1100;
let rowFxTimer = 0;
function startRowFx() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    rowFxT0 = performance.now();
    applyRowFx();
}
function applyRowFx() {
    const list = document.getElementById('assets-list');
    if (!list || !rowFxT0) return;
    const el = performance.now() - rowFxT0;
    if (el > ROW_FX_MS) { rowFxT0 = 0; list.querySelectorAll('.fx-row').forEach(c => c.classList.remove('fx-row')); return; }
    [...list.children].forEach((c, i) => {
        const card = /** @type {HTMLElement} */ (c);
        card.style.setProperty('--d', `${Math.min(i, 8) * 45 - el}ms`);
        card.classList.add('fx-row');
    });
    clearTimeout(rowFxTimer);
    rowFxTimer = setTimeout(applyRowFx, ROW_FX_MS - el + 20);
}
