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
/** สีกลุ่มบนแถวเลิกใช้แล้ว (เก็บชื่อฟังก์ชันไว้ไม่ให้ที่เรียกพัง) */
// eslint-disable-next-line no-unused-vars
function paintBucket(card, asset) { card.style.removeProperty('--bk'); }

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
    const { items, byValue, total, cur, ranked } = planStats();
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
    // การ์ดสัดส่วนสินทรัพย์ถูกเอาออกจากหน้าแล้ว (ผู้ใช้ไม่ใช้) · เหลือแค่ส่งสรุปพอร์ตให้หน้า Watchlist
    el.hidden = true;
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
