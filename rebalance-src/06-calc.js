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
        tiersDone: a.tiersDone || [false, false, false],
        ...(a.navManual ? { navManual: a.navManual } : {})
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
    return `<span class="plan-head">🎯 เป้านักวิเคราะห์</span><span class="asset-fv-main"><span class="asset-fv-price">${h.fv}</span>${oppHtml}</span>${gainHtml}`;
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
    // ไอคอนสัญญาณ 1 อัน · กติกาเดียวกับหน้า Watchlist/หน้าหุ้น (src/lib/row-signal.ts): งบ/ปันผล → แนวรับ/ต้าน (ราคาสด) → ลดราคา → กลับตัว
    const ico = (icon, tone, title) => `<span class="sig-ico tone-${tone}" title="${title}" aria-label="${title}">${sigIconHtml(icon)}</span>`;
    const name = String(asset.name || '').toUpperCase();
    const ws = cash ? null : (wlSignals()[name.endsWith('.BK') ? `${name.slice(0, -3)}::TH` : `${name}::US`] || null);
    const list = ws ? signalListJs(ws, getPrice(asset.name)).slice(0, 3) : [];
    for (const rs of list) html += ico(rs.icon, rs.tone, rs.title || rs.text);
    if (!list.length && !cash && sig && sig.cls !== 'hold') html += ico(sig.cls === 'buy' ? '🛡️' : '🧱', sig.cls === 'buy' ? 'good' : 'bad', `${sig.cls === 'buy' ? 'ใกล้แนวรับ' : 'ใกล้แนวต้าน'} · ${sig.sub || ''}`);
    // คำแนะนำปรับสัดส่วน (ซื้อ/ขายเท่าไร) อยู่ในแถวที่กางออก · แถวโชว์แค่ Stage + ไอคอน 3 อัน เหมือนหน้า Watchlist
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
        // รอราคาสด: จองที่ไว้เป็นแถบวิบวับ (หน้าไม่กระโดดตอนตัวเลขมา) · เกิน 8 วิยังไม่มี → ซ่อน
        if (!el.dataset.shown) {
            const t0 = Number(el.dataset.waitAt || 0) || Date.now();
            el.dataset.waitAt = String(t0);
            const stale = Date.now() - t0 > 8000;
            el.hidden = stale;
            el.className = 'hero-day is-wait';
            el.innerHTML = '<i class="hd-sk"></i><i class="hd-sk hd-sk2"></i>';
            if (!stale) { clearTimeout(el.__waitT); el.__waitT = setTimeout(updateDayChange, 8100 - (Date.now() - t0)); }
        } else el.hidden = true;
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
    const html = (p, c) => `<span class="hd-tag">${label}</span><b>${up ? '+' : '−'}${fmt(Math.abs(p), 2)}%</b> <span class="hd-amt">${up ? '+' : '−'}${fmtUsd(Math.abs(c))}</span>`;
    if (!el.dataset.shown) {
        // ครั้งแรกที่ได้ราคา: ค่อยๆ ขึ้นมา + ตัวเลขนับขึ้นจาก 0 (สั้นๆ 0.7 วิ)
        el.dataset.shown = '1';
        clearTimeout(el.__waitT);
        el.classList.add('fx-in');
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.innerHTML = html(pct, change); return; }
        const t0 = performance.now(), D = 700;
        const step = now => {
            const k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 3);
            const cur = computeDayChange();   // ราคาอาจอัปเดตระหว่างนับ → นับเข้าหาค่าล่าสุด
            el.innerHTML = html(cur.pct * e, cur.change * e);
            if (k < 1) requestAnimationFrame(step); else el.classList.remove('fx-in');
        };
        requestAnimationFrame(step);
        return;
    }
    if (el.classList.contains('fx-in')) return;   // กำลังนับอยู่ → ให้แอนิเมชันเขียนเอง
    el.innerHTML = html(pct, change);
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
        const pin = card.querySelector('.dt-pin');
        if (pin) {
            const prevTxt = pin.querySelector('.ps-px')?.textContent || '';
            pin.innerHTML = pinStripHtml(asset);
            const el = pin.querySelector('.ps-px');
            // กระพริบเฉพาะเมื่อตัวเลขที่เห็นเปลี่ยนจริง
            const num = t => parseFloat(t.replace(/[^0-9.]/g, ''));
            if (el && prevTxt && el.textContent !== prevTxt && num(prevTxt) > 0) flashEl(el, num(el.textContent || '') > num(prevTxt));
        }
        const priceCell = card.querySelector('.cell-price');
        if (priceCell) priceCell.innerHTML = priceCellHtml(asset);

        updateFvHeader(card, asset.name, asset);

        // เปลี่ยนเฉพาะเมื่อเนื้อหาต่างจริง (เขียนทับทุกรอบ = เอฟเฟ็คเด้ง/วงแสงเริ่มใหม่ → ดูกระพริบ)
        setHtmlIfChanged(card.querySelector('.asset-levels'), renderPriceLevelsInner(asset));
        setHtmlIfChanged(card.querySelector('.asset-advice'), renderAdviceInner(tradeSignal, action));
        setHtmlIfChanged(card.querySelector('.cr-acts'), rowActsHtml(asset, action, tradeSignal));
    });

    if (assetSheetIndex != null) {
        const item = assets.find(a => a.index === assetSheetIndex);
        if (item) updateAssetSheetLive({ ...item, asset: item.asset });
    }

    if (document.getElementById('settings-overlay')?.classList.contains('open')) {
        updateGroupTargetSum();
    }
}

/* สำเนาของ src/lib/row-signal.ts (หน้าปรับพอร์ตเป็น JS แยก) · แก้ที่หนึ่งต้องแก้อีกที่ */
const ROW_DIP = { good: ['🏷️', 'good', 'ลดราคา'], trap: ['⚠️', 'bad', 'ระวังกับดัก'], watch: ['👀', 'mid', 'น่าจับตา'], weak: ['🩹', 'mid', 'ลงลึก พื้นฐานอ่อน'] };
/** สำเนา signalList ใน src/lib/row-signal.ts · ลำดับ: งบ/ปันผล → แนวรับ/ต้าน (ราคาสด) → ลดราคา → กลับตัว → แนวโน้ม → งบที่ยังไกล
 * @param {any} ws @param {number} price */
function signalListJs(ws, price) {
    let tol = 1;
    try { const t = JSON.parse(localStorage.getItem('stock-sr-tag-settings') || '{}').tolerancePercent; if (Number.isFinite(t) && t > 0) tol = t; } catch { /* ignore */ }
    const lv = ws.lv?.[getSrMode()];
    let near = null;
    if (lv && price > 0) {
        const close = p => p > 0 && Math.abs(price - p) / p * 100 <= tol;
        const s = lv.filter(l => l.k === 's' && l.p < price).sort((a, b) => b.p - a.p)[0];
        const r = lv.filter(l => l.k === 'r' && l.p > price).sort((a, b) => a.p - b.p)[0];
        near = s && close(s.p) ? 'support' : r && close(r.p) ? 'resistance' : null;
    }
    // สูตรเดียวกับ src/lib/row-signal.ts · วันงบ/XD → ปฏิทินมีเลขวัน · แนวรับ/ต้าน → พื้น/เพดาน + ลูกศร
    const out = [];
    const ev = ws.event;
    const evDay = e => Number.isFinite(e.days) ? new Date(Date.now() + 7 * 3600000 + e.days * 86400000).getUTCDate() : '';
    const evItem = () => ({ icon: `${ev.kind === 'xd' ? 'xd' : 'cal'}:${evDay(ev)}`, tone: 'ev', text: ev.text, title: `${ev.text}${ev.title ? ' · ' + ev.title : ''}` });
    if (ev && ev.tone !== 'dim') out.push(evItem());
    if (near === 'support') out.push({ icon: 'SUP', tone: 'good', text: 'ใกล้แนวรับ', title: 'ราคาใกล้แนวรับ (จุดที่มักเด้งขึ้น)' });
    if (near === 'resistance') out.push({ icon: 'RES', tone: 'bad', text: 'ใกล้แนวต้าน', title: 'ราคาใกล้แนวต้าน (จุดที่มักติดลงมา)' });
    if (ws.rev) { const up = ws.rev.dir === 'up', ok = ws.rev.kind === 'confirmed'; out.push({ icon: up ? '↗' : '↘', tone: ok ? (up ? 'good' : 'bad') : 'mid', text: `${ok ? '' : 'เริ่ม'}กลับตัว${up ? 'ขึ้น' : 'ลง'}`, title: ws.rev.verdict || '' }); }
    if (ws.trend && !ws.rev) { const k = ws.trend; out.push({ icon: k === 'up' ? '▲' : k === 'down' ? '▼' : '↔', tone: k === 'up' ? 'good' : k === 'down' ? 'bad' : 'mid', text: ws.trendLabel || '', title: `แนวโน้ม ${ws.trendLabel || ''}` }); }
    return out;
}

/* ลูกศรเป็น SVG (สำเนา SIG_SVG ใน src/lib/row-signal.ts) ให้อยู่กลางวงทุกเครื่อง */
const SIG_SVG = { SUP: ['M4 19h16M12 15.5V5M8 9l4-4 4 4'], RES: ['M4 5h16M12 8.5V19M8 15l4 4 4-4'], '↗': ['M7 17 17 7M9 7h8v8'], '↘': ['M7 7l10 10M17 9v8H9'], '↔': ['M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4'], '▲': ['M12 6.5 18.5 17h-13z', 1], '▼': ['M12 17.5 5.5 7h13z', 1] };
/** @param {string} icon */
function sigIconHtml(icon) {
    const cal = /^(cal|xd):(\d*)$/.exec(icon);
    if (cal) {
        const xd = cal[1] === 'xd';
        return `<svg class="sig-svg sig-cal${xd ? ' is-xd' : ''}" viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><rect x="2.5" y="3.5" width="19" height="18" rx="3.5" class="cal-body"/><path d="M2.5 7A3.5 3.5 0 0 1 6 3.5h12A3.5 3.5 0 0 1 21.5 7v3h-19z" class="cal-head"/>${xd ? '<text x="12" y="9.1" text-anchor="middle" class="cal-xd">XD</text>' : ''}<text x="12" y="19" text-anchor="middle" class="cal-day">${cal[2] || '•'}</text></svg>`;
    }
    const s = SIG_SVG[icon];
    if (!s) return icon;
    return `<svg class="sig-svg" viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" fill="${s[1] ? 'currentColor' : 'none'}" stroke="${s[1] ? 'none' : 'currentColor'}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="${s[0]}"/></svg>`;
}

/* กระพริบสีเมื่อราคาเปลี่ยน (เขียว=ขึ้น แดง=ลง) · ใช้ animation ของ CSS อย่างเดียว */
/** @param {Element|null} el @param {boolean} up */
function flashEl(el, up) {
    if (!el) return;
    el.classList.remove('fx-up', 'fx-down');
    void (/** @type {HTMLElement} */ (el)).offsetWidth;
    el.classList.add(up ? 'fx-up' : 'fx-down');
}

/** @param {Element|null} el @param {string} html */
function setHtmlIfChanged(el, html) {
    if (!el) return;
    const h = /** @type {HTMLElement & { __html?: string }} */ (el);
    if (h.__html === html) return;
    if (h.__html === undefined) {
        // ครั้งแรก: เทียบกับที่วาดไว้ตอนสร้างแถว (ผ่านการแปลงของเบราว์เซอร์แบบเดียวกัน)
        const t = document.createElement('template');
        t.innerHTML = html;
        h.__html = html;
        if (t.innerHTML === el.innerHTML) return;
    }
    h.__html = html;
    el.innerHTML = html;
}
