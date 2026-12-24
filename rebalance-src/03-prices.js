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
                // เก็บข้อมูลราคาสด (% วันนี้ / นอกเวลา / สถานะตลาด) ที่มีอยู่แล้วไว้ · ราคาจากเส้นทางวิเคราะห์อาจแคชไว้นาน
                // → ถ้ามีราคาสดที่ใหม่กว่า (ภายใน 15 นาที) ใช้ราคาสด ไม่ให้ตัวเลขถอยกลับแล้วค่อยกลับมา (ดูเหมือนโหลดใหม่)
                const live = priceCache[symbol];
                const liveFresh = live && live.price > 0 && Number.isFinite(live.changePercent) && Date.now() - (live.at || 0) < 15 * 60000;
                priceCache[symbol] = {
                    ...(liveFresh ? { ext: live.ext || null, changePercent: live.changePercent, marketState: live.marketState || null } : {}),
                    price: liveFresh ? live.price : data.price,
                    at: liveFresh ? live.at : Date.now(),
                    analysisAt: Date.now(),
                    fairValue: data.fairValue || null,
                    srLevels: data.srLevels || null,
                    srAll: data.srAll || null,
                    plan: data.plan || null,
                    // แผนซื้อ 3 ไม้: แนวรับทุกระดับ + ความผันผวนรายวัน
                    supports: Array.isArray(data.supports) ? data.supports : [],
                    atr: Number.isFinite(data.atr) ? data.atr : null,
                    // Stage 1–4 (สูตรเดียวกับหน้าวิเคราะห์หุ้น)
                    stage: data.stage || null,
                };
                rememberPlan(symbol, data.plan);
            } else {
                priceCache[symbol] = { ...(priceCache[symbol] || {}), price: priceCache[symbol]?.price || 0, error: true };
            }
        } catch {
            priceCache[symbol] = { ...(priceCache[symbol] || {}), price: priceCache[symbol]?.price || 0, error: true };
        }
    }));

    // ไม่พบเป็นหุ้น (และไม่ใช่หุ้นไทย) → อาจเป็นกองทุนไทยที่รหัสคล้ายหุ้น US
    // (ลองครั้งเดียวต่อการเปิดหน้า กันยิงซ้ำทุกรอบ)
    const asFund = stockSyms.filter(sym => priceCache[sym]?.error && !priceCache[sym]?.analysisAt && !/\.BK$/i.test(sym) && !fundSyms.includes(sym) && !fundTried.has(sym));
    asFund.forEach(sym => fundTried.add(sym));
    if (asFund.length) await fetchFundNavs(asFund);

    priceFetching = false;
    // ราคาจากเส้นทางวิเคราะห์อาจแคชไว้ ~15 นาที → ทับด้วยราคาสด
    // (หน้าอื่นเพิ่งดึงราคาชุดเดียวกันมาให้ภายใน 15 วิ = ใช้ของเดิม ไม่ดึงซ้ำ)
    if (force || !(Date.now() - (lastLiveAt || 0) < 15000)) await fetchLiveQuotes(false);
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
/* NAV ที่กรอกเองจากแอปธนาคาร (ใช้ตอนแหล่งข้อมูลทางการค้าง)
 * ค่าทางการวันเดียวกันหรือใหม่กว่ามาเมื่อไหร่ → ใช้ค่าทางการ แล้วลบค่าที่กรอกทิ้ง · คืน true = พอร์ตเปลี่ยน (ต้องบันทึก) */
/** @param {string} name */
function applyManualNav(name) {
    const m = myPortfolio.find(a => a.name === name && a.navManual)?.navManual;
    if (!m) return false;
    const pc = priceCache[name];
    if (pc && !pc.manual && !pc.error && pc.navDate && pc.navDate >= m.date) {
        for (const a of myPortfolio) if (a.name === name) delete a.navManual;
        return true;
    }
    priceCache[name] = { ...(pc || {}), price: m.nav, navDate: m.date, manual: true, error: false, changePercent: undefined };
    return false;
}
/** แตะ "กรอก NAV เอง" ในรายละเอียดกองทุน */
function editManualNav(e, name) {
    e?.stopPropagation?.();
    const cur = myPortfolio.find(a => a.name === name)?.navManual;
    const navIn = prompt(`NAV ของ ${name} (บาท/หน่วย) จากแอปธนาคาร\nเว้นว่าง = ใช้ค่าทางการ`, cur ? String(cur.nav) : '');
    if (navIn == null) return;
    if (!navIn.trim()) {
        for (const a of myPortfolio) if (a.name === name) delete a.navManual;
        if (priceCache[name]?.manual) delete priceCache[name];
        persistPortfolio(); fetchPrices().then(() => renderAndCalculate()); return;
    }
    const nav = Number(navIn.replace(/,/g, ''));
    if (!(nav > 0)) { showToast?.('NAV ไม่ถูกต้อง'); return; }
    const y = new Date(Date.now() + 7 * 3600_000 - 86400_000);   // ค่าเริ่มต้น = เมื่อวาน (NAV ประกาศช้า 1 วัน)
    const defDate = cur?.date ? cur.date.split('-').reverse().join('/') : `${y.getUTCDate()}/${y.getUTCMonth() + 1}/${y.getUTCFullYear() + 543 - 2500}`;
    const dIn = prompt('NAV ของวันที่ (วัน/เดือน/ปี เช่น 2/12/69)', defDate);
    if (dIn == null) return;
    const [d, mo, yr] = dIn.split(/[\/.\-\s]+/).map(Number);
    const year = !yr ? new Date().getFullYear() : yr < 100 ? yr + 2500 - 543 : yr > 2400 ? yr - 543 : yr;
    const date = d >= 1 && d <= 31 && mo >= 1 && mo <= 12 ? `${year}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '';
    if (!date || Date.parse(date) > Date.now() + 86400_000) { showToast?.('วันที่ไม่ถูกต้อง'); return; }
    const official = priceCache[name] && !priceCache[name].manual ? priceCache[name].navDate : null;
    if (official && official >= date) { showToast?.(`ค่าทางการ (${official}) ใหม่กว่าแล้ว ไม่ต้องกรอก`); return; }
    for (const a of myPortfolio) if (a.name === name) a.navManual = { nav, date };
    applyManualNav(name);
    persistPortfolio();
    renderAndCalculate();
    showToast?.(`บันทึก NAV ${name} = ${nav} (${dIn})`);
}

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
    // ทับด้วยค่าที่กรอกเอง (ถ้าใหม่กว่า) · ค่าทางการตามทันแล้ว = ลบค่าที่กรอก แล้วบันทึกพอร์ต
    if (codes.map(applyManualNav).some(Boolean)) persistPortfolio();
}

async function fetchLiveQuotes(render = true) {
    // ราคาสดเฉพาะหุ้น (กองทุนใช้ NAV วันละครั้ง)
    const symbols = [...new Set(myPortfolio.filter(a => !isCashAsset(a) && !isFundAsset(a)).map(a => a.name).filter(Boolean))];
    if (!symbols.length || liveFetching) return 0;
    liveFetching = true;
    let n = 0;
    try {
        const items = symbols.map(s => /\.BK$/i.test(s) ? `${encodeURIComponent(s)}:TH` : `${encodeURIComponent(s)}:US`).join(',');
        // พ่วงเรท USD/THB มาในคำขอเดียวกัน
        const itemsFx = `${items},${encodeURIComponent('THB=X')}:US`;
        const res = await fetch(`/api/quotes?items=${itemsFx}`, { cache: 'no-store', signal: tdTimeout(12000) });   // ค้าง = ไม่ล็อกการดึงราคาถาวร
        if (!res.ok) { livePauseUntil = Date.now() + 30000; return 0; }
        const { quotes } = await res.json();
        // ราคาชุดเดียวทั้งเว็บ: ส่งให้ Watchlist / หน้าหุ้น / หุ้นเด่น ด้วย
        if (window.LivePrices && quotes) window.LivePrices.publish(quotes);
        applySharedFx(quotes?.['THB=X::US']);
        for (const s of symbols) {
            const q = quotes?.[`${s}::${/\.BK$/i.test(s) ? 'TH' : 'US'}`];
            if (!q || !(q.price > 0)) continue;
            priceCache[s] = { ...(priceCache[s] || {}), price: q.price, ext: q.ext || null, changePercent: Number.isFinite(q.changePercent) ? q.changePercent : null, marketState: q.marketState || null, at: Date.now(), error: false };
            n++;
        }
        if (n) { lastLiveAt = Date.now(); savePriceCache(); }
        // ตลาดของทุกตัวปิดหมด (กลางคืน/เสาร์-อาทิตย์) → ราคาไม่ขยับ ดึงนาทีละครั้งพอ (เดิมทุก 5 วิ)
        const qs = quotes ? Object.entries(quotes).filter(([k]) => k !== 'THB=X::US').map(([, v]) => v) : [];   // เรทแลกเงิน 24 ชม. ไม่นับ
        if (qs.length && qs.every(q => q && q.marketState === 'CLOSED')) livePauseUntil = Date.now() + 60000;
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

/* อัตราแลกเปลี่ยนที่หน้าอื่นดึงมาพร้อมราคา → ใช้เลย ไม่ต้องดึงแยก */
function applySharedFx(v) {
    if (!v || !(v.price > 0) || v.price === usdThbMid) return;
    usdThbMid = v.price;
    fxAt = Date.now();
    applyFxMode();
    renderFxRate();
    if (document.querySelector('.asset-card')) recalculate();
}

/* รับราคาที่หน้าอื่นดึงมา (ราคาชุดเดียวทั้งเว็บ) → อัปเดตพอร์ตทันที ไม่ต้องรอรอบของตัวเอง */
function applySharedPrices(map, render) {
    if (!map) return 0;
    // ตอนโหลดสคริปต์ (render=false) ตัวแปรเรทยังไม่ถูกประกาศ → ใช้เรทที่จำไว้ใน bootstrap แทน
    if (render) applySharedFx(map[window.LivePrices.key('THB=X::US')]);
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
        startRowFx();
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
    // หน้าปรับพอร์ตซ่อนอยู่ (โหลดไว้ล่วงหน้า) → ไม่ดึง · กลับมาเปิดแท็บค่อยดึงตอนแสดง (ข้อความ rbActive)
    if (rbLive() && Date.now() - lastLiveAt > 15000) fetchLiveQuotes();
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
