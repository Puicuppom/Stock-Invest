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
