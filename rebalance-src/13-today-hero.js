/* หน้าปรับพอร์ต · การ์ด "วันนี้ทำอะไรดี" · วงเป้า · มาสคอตและเอฟเฟกต์
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */

/* ── ☀️ วันนี้ทำอะไรดี: ชุดเดียวกับหน้า Watchlist (คำนวณที่หน้าหลัก ส่งผ่าน todayPlan:v1) ── */
let todayView = null;
/* ข้อมูลการ์ดวันนี้มาจากหน้าอื่น/เครื่องเก่า → ตรวจรูปแบบก่อนใช้ (เสีย = ไม่แสดง ไม่ให้หน้าล่ม) */
function tdNorm(v) {
    if (!v || typeof v !== 'object') return null;
    const arr = x => (Array.isArray(x) ? x.filter(it => it && typeof it === 'object' && typeof it.id === 'string' && typeof it.symbol === 'string') : []);
    const g = v.glance && typeof v.glance === 'object' ? v.glance : null;
    const next = g?.next && Number.isFinite(g.next.at) && typeof g.next.day === 'string' && typeof g.next.title === 'string' ? g.next : null;
    const movers = Array.isArray(g?.movers) ? g.movers.filter(m => m && typeof m.id === 'string' && typeof m.symbol === 'string' && Number.isFinite(m.pct)) : [];
    return { ...v, buy: arr(v.buy), trim: arr(v.trim), review: arr(v.review), watch: arr(v.watch), hold: Number.isFinite(v.hold) ? v.hold : 0,
        glance: g ? { next, movers, dayPct: Number.isFinite(g.dayPct) ? g.dayPct : null } : null };
}
try { todayView = tdNorm(JSON.parse(localStorage.getItem('todayPlan:v1') || 'null')); } catch { /* ignore */ }
let todayOpen = false;
try { todayOpen = localStorage.getItem('todayOpen2') === '1'; } catch { /* ignore */ }
const tdEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tdMoney = n => '$' + Math.round(n).toLocaleString('en-US');
function tdAssetIndex(id) {
    const [sym, mkt] = String(id).split('::');
    const want = (mkt === 'TH' ? sym + '.BK' : sym).toUpperCase();
    return myPortfolio.findIndex(a => String(a.name).toUpperCase() === want);
}
function todayTap(id, kind, pfId) {
    // เรื่องของพอร์ตอื่น → สลับพอร์ตแล้วเปิดหน้าซื้อขายให้ต่อหลังโหลด
    if (kind !== 'watch' && pfId && pfId !== activePortfolioId && portfolioIndex.list.some(p => p.id === pfId)) {
        try { sessionStorage.setItem('tdOpenAfter', JSON.stringify({ id, kind })); } catch { /* ignore */ }
        switchPortfolio(pfId);
        return;
    }
    const i = kind === 'watch' ? -1 : tdAssetIndex(id);
    if (i >= 0) { openAssetSheet(i, kind === 'review' ? 'settings' : 'trade'); return; }
    try { (window.top || window).location.href = '/?open=' + encodeURIComponent(id); } catch { location.href = '/?open=' + encodeURIComponent(id); }
}
function toggleToday() {
    todayOpen = !todayOpen;
    try { localStorage.setItem('todayOpen2', todayOpen ? '1' : '0'); } catch { /* ignore */ }
    renderTodayCard();
}
/* แถบภาพรวม 3 ช่อง (สูตรเดียวกับหน้า Watchlist: src/lib/today-glance.ts) */
const TD_US_HOLIDAYS = new Set(['2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24']);
function tdNyToMs(date, hm) {
    const [y, m, d] = date.split('-').map(Number), [hh, mm] = hm.split(':').map(Number);
    const guess = Date.UTC(y, m - 1, d, hh, mm);
    const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(guess));
    const g = t => Number(p.find(x => x.type === t)?.value);
    return guess + (guess - Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')));
}
function tdMarketClock(now) {
    const ny = ms => {
        const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(new Date(ms));
        const g = t => p.find(x => x.type === t)?.value || '';
        return { date: `${g('year')}-${g('month')}-${g('day')}`, wd: g('weekday'), min: Number(g('hour')) * 60 + Number(g('minute')) };
    };
    const trading = n => !['Sat', 'Sun'].includes(n.wd) && !TD_US_HOLIDAYS.has(n.date);
    const dur = ms => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? `${m} นาที` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} ชม.`; };
    const n = ny(now);
    if (trading(n) && n.min >= 570 && n.min < 960) return { open: true, label: 'US ปิดอีก', text: dur(tdNyToMs(n.date, '16:00') - now) };
    for (let k = 0; k < 10; k++) {
        const d = ny(now + k * 86400000);
        if (!trading(d) || (k === 0 && d.min >= 570)) continue;
        const at = tdNyToMs(d.date, '09:30');
        if (at <= now) continue;
        const t = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));
        return at - now < 20 * 3600000 ? { open: false, label: 'US เปิดอีก', text: dur(at - now) } : { open: false, label: 'US เปิด', text: `${new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', weekday: 'short' }).format(new Date(at))} ${t}` };
    }
    return { open: false, label: 'US', text: 'ปิด' };
}
function tdRelDay(iso, now) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(now));
    const d = Math.round((Date.parse(iso) - Date.parse(today)) / 86400000);
    if (d <= 0) return 'วันนี้';
    if (d === 1) return 'พรุ่งนี้';
    return ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'][new Date(iso + 'T00:00:00Z').getUTCDay()];
}
/* แถบภาพรวมแบบวิ่งเอง (เหมือนหน้าข่าวเด่น): ตลาด US · ประกาศถัดไป · หุ้นขยับแรงสูงสุด 3 ตัว
 * ซ้ำ 4 ชุดให้วนต่อเนื่อง · ปัด/ลาก/หมุนล้อเลื่อนเองได้ · ชี้เมาส์ค้าง = หยุด (ตรรกะเดียวกับ src/hooks/useAutoScroll.ts) */
const TD_REPS = 4;
let tdTickCount = 0;
function tdGlanceHtml(v) {
    const now = Date.now(), mk = tdMarketClock(now);
    const nx = v.glance?.next && v.glance.next.at > now - 3600000 ? v.glance.next : null;
    const movers = (v.glance?.movers || []).slice(0, 3);
    const go = url => `try{(window.top||window).location.href='${url}'}catch(e){location.href='${url}'}`;
    const set = rep => {
        const hide = rep ? ' aria-hidden="true" tabindex="-1"' : '';
        return `<div class="tg-tile${mk.open ? ' on' : ''}"${rep ? ' aria-hidden="true"' : ''}><small><i class="tg-dot"></i>${mk.label}</small><b>${mk.text}</b></div>`
            + (nx ? `<button type="button" class="tg-tile"${hide} onclick="${go('/screener')}"><small>📅 ${tdRelDay(nx.day, now)}${nx.time ? ' ' + nx.time : ''}</small><b>${tdEsc(nx.title)}</b></button>` : '')
            + movers.map(mv => `<button type="button" class="tg-tile"${hide} onclick="todayTap('${tdEsc(mv.id)}','watch')"><small>🔥</small><b>${tdEsc(mv.symbol)} <span class="${mv.pct >= 0 ? 'up' : 'down'}">${mv.pct >= 0 ? '+' : ''}${mv.pct.toFixed(1)}%</span></b></button>`).join('');
    };
    tdTickCount = 1 + (nx ? 1 : 0) + movers.length;
    const loop = tdTickCount >= 2;
    return `<div class="td-glance${loop ? ' is-ticker' : ''}" id="td-glance">${loop ? Array.from({ length: TD_REPS }, (_, r) => set(r)).join('') : set(0)}</div>`;
}
/* ตัววิ่ง: ตัวเดียวทั้งหน้า · การ์ดวาดใหม่ทุกนาที → จำตำแหน่งแล้วเกาะแถบใหม่ต่อ */
const tdTick = { el: null, pos: 0, hold: 0, down: false, dragX: 0, dragStart: 0, moved: false, last: 0, raf: 0 };
function tdTickPeriod(el) { const a = el.children[0], b = el.children[tdTickCount]; return a && b ? b.offsetLeft - a.offsetLeft : 0; }
function tdTickWrap() {
    const el = tdTick.el, p = el ? tdTickPeriod(el) : 0;
    if (!p) return;
    if (el.scrollLeft >= p) el.scrollLeft -= p; else if (el.scrollLeft <= 0) el.scrollLeft += p;
    tdTick.pos = el.scrollLeft;
}
function tdTickHold() { tdTick.hold = performance.now() + 2500; }
function tdTickAttach() {
    const el = document.getElementById('td-glance');
    if (!el || !el.classList.contains('is-ticker')) { tdTick.el = null; return; }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    el.scrollLeft = tdTick.pos; tdTick.pos = el.scrollLeft; tdTick.el = el;
    el.addEventListener('touchstart', tdTickHold, { passive: true });
    el.addEventListener('touchmove', tdTickHold, { passive: true });
    el.addEventListener('mouseenter', tdTickHold); el.addEventListener('mousemove', tdTickHold);
    el.addEventListener('scroll', () => { if (Math.abs(el.scrollLeft - tdTick.pos) > 2) { tdTickHold(); tdTickWrap(); } }, { passive: true });
    el.addEventListener('wheel', e => { const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; if (!d) return; e.preventDefault(); el.scrollLeft += d; tdTickWrap(); tdTickHold(); }, { passive: false });
    el.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button !== 0) { tdTickHold(); return; } tdTick.down = true; tdTick.moved = false; tdTick.dragX = e.clientX; tdTick.dragStart = el.scrollLeft; el.classList.add('is-drag'); });
    el.addEventListener('click', e => { if (tdTick.moved) { e.preventDefault(); e.stopPropagation(); tdTick.moved = false; } }, true);
    if (!tdTick.raf) tdTick.raf = requestAnimationFrame(tdTickStep);
}
function tdTickStep(t) {
    const dt = tdTick.last ? Math.min(100, t - tdTick.last) : 0;
    tdTick.last = t;
    const el = tdTick.el;
    if (el && el.isConnected && !tdTick.down && t > tdTick.hold && !document.hidden) {
        tdTick.pos += 28 * dt / 1000;
        el.scrollLeft = tdTick.pos;
        if (el.scrollLeft >= tdTickPeriod(el)) tdTickWrap();
    }
    tdTick.raf = requestAnimationFrame(tdTickStep);
}
window.addEventListener('pointermove', e => { const el = tdTick.el; if (!tdTick.down || !el) return; const dx = e.clientX - tdTick.dragX; if (Math.abs(dx) > 3) tdTick.moved = true; el.scrollLeft = tdTick.dragStart - dx; tdTickWrap(); tdTick.dragStart = el.scrollLeft + dx; });
window.addEventListener('pointerup', () => { if (!tdTick.down) return; tdTick.down = false; tdTick.el?.classList.remove('is-drag'); tdTickHold(); });
setInterval(() => { if (todayView && !document.hidden) renderTodayCard(); }, 60000);

let todaySel = null;
const TD_VERB = { buy: 'ซื้อ', trim: 'ลด', review: 'ทบทวน', watch: 'จับตา' };
function todayPick(key) { todaySel = todaySel === key ? null : key; renderTodayCard(); }
/* รูปแพะ: เก็บในเครื่องถาวร · เปลี่ยนรูปเมื่อไรให้เพิ่มเลขเวอร์ชันนี้ (ทั้งที่นี่และ src/lib/mascot.ts) */
var MASCOT_V = 3;   // var: ใช้ได้แม้ถูกเรียกก่อนบรรทัดนี้ (ตอนเรนเดอร์ครั้งแรก)
function mascotSrc(m) { return `/mascot/${m}.webp?v=${MASCOT_V || 3}`; }

function renderTodayCard() {
    const el = document.getElementById('today-card');
    if (!el) return;
    const v = todayView;
    if (!v) { el.hidden = true; return; }
    const acts = v.buy.length + v.trim.length + v.review.length;
    const items = [...v.buy.map(it => ({ it, kind: 'buy' })), ...v.trim.map(it => ({ it, kind: 'trim' })), ...v.review.map(it => ({ it, kind: 'review' })), ...v.watch.map(it => ({ it, kind: 'watch' }))];
    const keyOf = (kind, it) => `${kind}:${it.pf?.id || ''}:${it.id}`;
    const multi = new Set(items.map(x => x.it.pf?.id).filter(Boolean)).size > 1;
    const cur = items.find(x => keyOf(x.kind, x.it) === todaySel) || null;
    const chips = items.map(({ it, kind }) => {
        const key = keyOf(kind, it);
        return `<button type="button" class="tq tq-${kind}${todaySel === key ? ' on' : ''}" aria-expanded="${todaySel === key}" onclick="todayPick('${tdEsc(key)}')"><b>${TD_VERB[kind]}</b>${tdEsc(it.symbol)}${multi && it.pf ? `<small class="tq-pf">${tdEsc(it.pf.name)}</small>` : ''}${it.amount > 0 && kind !== 'watch' ? `<em>~${tdMoney(it.amount)}</em>` : ''}</button>`;
    }).join('');
    let detail = '';
    if (cur) {
        const it = cur.it, k = cur.kind;
        const amt = it.amount > 0 && k !== 'watch' ? `<p>${k === 'trim' ? 'ลดลงราว' : 'เติมราว'} <b>${tdMoney(it.amount)}</b> ให้กลับเข้าเป้า</p>` : '';
        const tr = k === 'buy' && Array.isArray(it.tranches) && it.tranches.length ? `<p class="td-tr">${it.tranches.map(t => `ไม้${t.n} ${t.now ? 'ซื้อเลย' : '≤' + t.price.toFixed(2)} (${tdMoney(t.amount)})`).join(' · ')}</p>` : '';
        const other = it.pf && it.pf.id !== activePortfolioId;
        const goLabel = k === 'watch' ? `เปิด ${tdEsc(it.symbol)} →` : other ? `ไปพอร์ต ${tdEsc(it.pf.name)} →` : tdAssetIndex(it.id) < 0 ? `เปิด ${tdEsc(it.symbol)} →` : (k === 'review' ? 'ตั้งค่า →' : 'ซื้อ/ขาย →');
        const pfLine = it.pf ? `<p class="td-pf">พอร์ต ${tdEsc(it.pf.name)}${other ? ' (ไม่ใช่พอร์ตที่เปิดอยู่)' : ''}</p>` : '';
        detail = `<div class="td-detail tq-${k}-d"><p><b>${tdEsc(it.symbol)}</b> · ${tdEsc(it.why)}</p>${pfLine}${amt}${tr}<button type="button" class="td-go" onclick="todayTap('${tdEsc(it.id)}','${k}','${tdEsc(it.pf?.id || '')}')">${goLabel}</button></div>`;
    }
    el.innerHTML = `
        <div class="td-head">
            <span class="td-title">☀️ วันนี้ทำอะไรดี${acts ? `<i class="td-count" aria-label="${acts} เรื่องน่าทำ">${acts}</i>` : ''}</span>
            <small>${acts ? `${acts} เรื่องน่าทำ · แตะเพื่อดูรายละเอียด` : `✅ พอร์ตอยู่ในแผน · ไม่ต้องทำอะไร · ถือ ${v.hold} ตัว`}</small>
        </div>
        ${items.length ? `<div class="td-quick">${chips}</div>` : ''}
        ${detail}
        ${tdGlanceHtml(v)}`;
    el.classList.toggle('has-acts', !!acts);
    el.hidden = false;
    tdTickAttach();
}
function setTodayView(v) { todayView = tdNorm(v); renderTodayCard(); }
try { new BroadcastChannel('investpui-today').onmessage = e => setTodayView(e.data); } catch { /* ignore */ }
window.addEventListener('storage', e => {
    if (e.key === 'todayPlan:v1') { try { setTodayView(JSON.parse(e.newValue || 'null')); } catch { /* ignore */ } }
    else if (e.key === 'todayOpen2') { todayOpen = e.newValue === '1'; renderTodayCard(); }
});
document.addEventListener('DOMContentLoaded', renderTodayCard);
// เปิดหน้าซื้อขายต่อ หลังสลับพอร์ตจากการ์ดวันนี้
setTimeout(() => {
    try {
        const p = JSON.parse(sessionStorage.getItem('tdOpenAfter') || 'null');
        if (!p) return;
        sessionStorage.removeItem('tdOpenAfter');
        if (tdAssetIndex(p.id) >= 0) todayTap(p.id, p.kind);
    } catch { /* ignore */ }
}, 900);
if (document.readyState !== 'loading') setTimeout(renderTodayCard, 0);

/* วงแหวนเป้าสัดส่วนรวม (มือถือ) · ครบ 100 = เขียว */
function renderTargetRing(total) {
    const el = document.getElementById('target-ring');
    if (!el) return;
    const ok = Math.abs(total - 100) <= 0.005, C = 2 * Math.PI * 26, f = Math.max(0, Math.min(total, 100)) / 100;
    el.className = 'hero-ring ' + (ok ? 'ok' : 'warn');
    el.innerHTML = `<svg viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="26" class="rg-bg"/><circle cx="30" cy="30" r="26" class="rg-fg" stroke-dasharray="${(C * f).toFixed(1)} ${C.toFixed(1)}"/></svg><b>${fmt(total, Number.isInteger(Math.round(total * 100) / 100) ? 0 : 1)}</b><small>% เป้า</small>`;
    el.hidden = false;
}


/* ── เอฟเฟกต์ในการ์ดมูลค่าพอร์ต (canvas) ─────────────────────────
 * ขึ้น: ดาวตกพุ่งเป็นสาย + ดาวระยิบ + ประกายไฟท้ายจรวด
 * ลง:  ฝนตกเฉียง (ไกล/ใกล้ต่างความเร็ว) + น้ำกระเซ็นเป็นวงบนแอ่งน้ำ
 * นิ่ง: ไอกาแฟลอยขึ้นจากแก้ว ม้วนตัวแล้วจางหาย
 * หยุดเองเมื่อซ่อนหน้า/สลับแท็บ · ปิดถ้าเครื่องตั้งลดการเคลื่อนไหว */
var heroFx = (() => {   // var: updateDayChange อาจถูกเรียกก่อนบรรทัดนี้ตอนเรนเดอร์ครั้งแรก
    const cv = document.getElementById('hero-canvas');
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!cv || reduce) return { set() {} };
    const ctx = cv.getContext('2d');
    let mood = null, raf = 0, last = 0, W = 0, H = 0, dpr = 1;
    let parts = [], stars = [], spawnT = 0;
    const rnd = (a, b) => a + Math.random() * (b - a);
    function size() {
        const r = cv.getBoundingClientRect();
        dpr = Math.min(2, window.devicePixelRatio || 1);
        W = r.width; H = r.height;
        cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    // ตำแหน่งบนตัวแพะ (สัดส่วนของรูป) → พิกัดใน canvas
    function onMascot(fx, fy) {
        const m = document.getElementById('hero-mascot');
        if (!m || m.hidden) return null;
        const a = m.getBoundingClientRect(), c = cv.getBoundingClientRect();
        return { x: a.left - c.left + a.width * fx, y: a.top - c.top + a.height * fy, w: a.width, h: a.height, l: a.left - c.left, t: a.top - c.top };
    }
    function reset() {
        parts = []; spawnT = 0;
        stars = Array.from({ length: 22 }, () => ({ x: rnd(.42, 1) * W, y: rnd(0, .8) * H, r: rnd(.5, 1.5), p: rnd(0, 6.28), s: rnd(1.5, 3.5) }));
        if (mood === 'down') for (let i = 0; i < 48; i++) parts.push(drop(true));
    }
    function drop(anyY) {
        const z = Math.random();               // 0 = ไกล · 1 = ใกล้
        return { k: 'rain', x: rnd(.35, 1.08) * W, y: anyY ? rnd(-H, H) : rnd(-40, -5), vy: 420 + z * 420, vx: -40 - z * 40, len: 6 + z * 11, a: .1 + z * .25, w: .5 + z * .6, z };
    }
    function step(dt, t) {
        ctx.clearRect(0, 0, W, H);
        if (mood === 'up') {
            // ดาวระยิบ
            for (const s of stars) {
                const a = .25 + .75 * Math.max(0, Math.sin(t * s.s + s.p));
                ctx.fillStyle = `rgba(255,247,214,${a * .9})`;
                ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill();
            }
            // ดาวตก
            spawnT -= dt;
            if (spawnT <= 0) {
                spawnT = rnd(.35, 1.1);
                const sp = rnd(520, 820), ang = rnd(2.45, 2.75);   // พุ่งลงซ้าย
                parts.push({ k: 'shoot', x: rnd(.55, 1.1) * W, y: rnd(-20, .35 * H), vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 0, max: rnd(.55, .9), len: rnd(50, 110) });
            }
            // ประกายท้ายจรวด
            const fl = onMascot(.56, .93);
            if (fl && Math.random() < dt * 40) parts.push({ k: 'spark', x: fl.x + rnd(-8, 8), y: fl.y + rnd(-6, 6), vx: rnd(-70, -10), vy: rnd(30, 110), life: 0, max: rnd(.3, .7), r: rnd(.8, 2) });
        } else if (mood === 'down') {
            const pd = onMascot(.5, .9);
            for (const d of parts) if (d.k === 'rain') {
                d.x += d.vx * dt; d.y += d.vy * dt;
                // ตกถึงแอ่งน้ำ → กระเซ็น
                if (pd && d.z > .7 && d.y > pd.y + rnd(-6, 10) && d.x > pd.l + pd.w * .05 && d.x < pd.l + pd.w * .98) {
                    parts.push({ k: 'ring', x: d.x, y: d.y, life: 0, max: rnd(.35, .6), r: rnd(5, 9) });
                    for (let i = 0; i < 2; i++) parts.push({ k: 'splash', x: d.x, y: d.y, vx: rnd(-40, 40), vy: rnd(-90, -40), life: 0, max: .35 });
                    Object.assign(d, drop(false));
                } else if (d.y > H + 20) Object.assign(d, drop(false));
            }
        } else if (mood === 'flat') {
            const cup = onMascot(.405, .505);
            spawnT -= dt;
            if (cup && spawnT <= 0) {
                spawnT = .09;
                parts.push({ k: 'steam', x: cup.x + rnd(-5, 5), y: cup.y, vy: rnd(-26, -18), ph: rnd(0, 6.28), life: 0, max: rnd(2.2, 3.2), r: rnd(2.5, 4) });
            }
        }
        // วาด/อัปเดตอนุภาค
        const keep = [];
        for (const p of parts) {
            if (p.k === 'rain') {
                ctx.strokeStyle = `rgba(186,214,255,${p.a})`; ctx.lineWidth = p.w; ctx.lineCap = 'round';
                ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * p.len / p.vy, p.y - p.len); ctx.stroke();
                keep.push(p); continue;
            }
            p.life += dt; if (p.life > p.max) continue;
            const k = p.life / p.max;
            if (p.k === 'shoot') {
                p.x += p.vx * dt; p.y += p.vy * dt;
                const n = Math.hypot(p.vx, p.vy), tx = p.x - p.vx / n * p.len, ty = p.y - p.vy / n * p.len;
                const g = ctx.createLinearGradient(p.x, p.y, tx, ty);
                const a = k < .15 ? k / .15 : 1 - (k - .15) / .85;
                g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(.3, `rgba(253,230,138,${a * .6})`); g.addColorStop(1, 'rgba(253,230,138,0)');
                ctx.strokeStyle = g; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
                ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(tx, ty); ctx.stroke();
                ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.beginPath(); ctx.arc(p.x, p.y, 1.6, 0, 6.283); ctx.fill();
            } else if (p.k === 'spark') {
                p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 60 * dt;
                ctx.fillStyle = `rgba(253,${Math.round(186 - 80 * k)},${Math.round(116 - 90 * k)},${1 - k})`;
                ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1 - k * .5), 0, 6.283); ctx.fill();
            } else if (p.k === 'ring') {
                ctx.strokeStyle = `rgba(200,225,255,${.7 * (1 - k)})`; ctx.lineWidth = 1;
                ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r * (.3 + k * 1.4), p.r * (.1 + k * .45), 0, 0, 6.283); ctx.stroke();
            } else if (p.k === 'splash') {
                p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt;
                ctx.fillStyle = `rgba(210,230,255,${.8 * (1 - k)})`; ctx.beginPath(); ctx.arc(p.x, p.y, 1, 0, 6.283); ctx.fill();
            } else if (p.k === 'steam') {
                p.y += p.vy * dt;
                const sway = Math.sin(p.life * 2.2 + p.ph) * (4 + k * 10);
                const r = p.r + k * 11, a = (k < .12 ? k / .12 : 1 - (k - .12) / .88) * .42;
                const g = ctx.createRadialGradient(p.x + sway, p.y, 0, p.x + sway, p.y, r);
                g.addColorStop(0, `rgba(245,245,250,${a})`); g.addColorStop(.55, `rgba(235,235,242,${a * .45})`); g.addColorStop(1, 'rgba(235,235,242,0)');
                ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x + sway, p.y, r, 0, 6.283); ctx.fill();
            }
            keep.push(p);
        }
        parts = keep;
    }
    function loop(ts) {
        raf = requestAnimationFrame(loop);
        if (document.hidden || (typeof rbShown !== 'undefined' && !rbShown)) { last = ts; return; }
        const dt = Math.min(.05, (ts - (last || ts)) / 1000); last = ts;
        step(dt, ts / 1000);
    }
    new ResizeObserver(() => { size(); reset(); }).observe(cv);
    return {
        set(m) {
            if (m === mood) return;
            mood = m; size(); reset();
            if (!raf) raf = requestAnimationFrame(loop);
        },
    };
})();


/* แพะขึ้นทันทีตอนเปิดหน้า: โหลดรูปทั้ง 3 ไว้ก่อน + ใช้อารมณ์ครั้งล่าสุดของพอร์ตนี้ระหว่างรอราคา */
(function warmMascot() {
    for (const m of ['up', 'down', 'flat']) { const i = new Image(); i.decoding = 'async'; i.src = mascotSrc(m); }
    const mascot = document.getElementById('hero-mascot');
    if (!mascot) return;
    if (mascot.dataset.mood) { heroFx.set(mascot.dataset.mood); return; }   // เรนเดอร์ไปก่อน heroFx พร้อม → เริ่มเอฟเฟกต์ตอนนี้
    let mood = null;
    try { mood = localStorage.getItem('heroMood:' + activePortfolioId); } catch { /* ignore */ }
    if (!mood) return;
    mascot.dataset.mood = mood; mascot.src = mascotSrc(mood); mascot.hidden = false;
    const hero = mascot.closest('.hero'); if (hero) hero.dataset.mood = mood;
    heroFx.set(mood);
})();

// ประเภทพอร์ตถูกปรับอัตโนมัติ → บันทึกขึ้นคลาวด์ให้เครื่องอื่นตรงกัน
setTimeout(() => { if (window.__pfTypeAutoFixed) savePortfolioIndexToCloud().catch(() => {}); }, 4000);
