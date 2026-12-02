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
