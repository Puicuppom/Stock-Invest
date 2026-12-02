/* หน้าปรับพอร์ต · ลากเรียง · ท่าทางนิ้วบนแถว · ลากกลุ่ม · ปุ่มติดตั้งแอป
 * แก้ไฟล์นี้แล้วรัน npm run build:rebalance (หรือ npm run build) เพื่อรวมเป็น public/rebalance-app/app.js */

/* Drag to reorder (≡ handle — long-press or drag vertically) */
let drag = null;
const DRAG_PRESS_MS = 280;
const DRAG_MOVE_PX = 8;

function getPoint(e) {
    return e.touches ? e.touches[0] : e;
}

function activateDrag(point) {
    if (!drag || drag.active) return;
    const { card, list } = drag;
    const rect = card.getBoundingClientRect();

    drag.active = true;
    drag.placeholder = document.createElement('div');
    drag.placeholder.className = 'drag-placeholder';
    drag.placeholder.style.height = rect.height + 'px';
    list.insertBefore(drag.placeholder, card);

    card.classList.add('drag-float');
    card.style.width = rect.width + 'px';
    card.style.left = rect.left + 'px';
    card.style.top = (point.clientY - drag.offsetY) + 'px';

    list.classList.add('drag-active');
    document.body.classList.add('drag-active');
    if (navigator.vibrate) navigator.vibrate(15);
}

function movePlaceholder(clientY) {
    const cards = [...drag.list.querySelectorAll('.asset-card')];
    for (const card of cards) {
        if (card === drag.card) continue;
        const rect = card.getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) {
            drag.list.insertBefore(drag.placeholder, card);
            return;
        }
    }
    drag.list.appendChild(drag.placeholder);
}

function finishDrag() {
    if (!drag.active) return;
    const { card, list, placeholder } = drag;
    list.insertBefore(card, placeholder);
    placeholder.remove();

    card.classList.remove('drag-float');
    card.removeAttribute('style');
    list.classList.remove('drag-active');
    document.body.classList.remove('drag-active');

    const cards = [...list.querySelectorAll('.asset-card')];
    const reordered = cards.map(c => myPortfolio[parseInt(c.dataset.index)]);
    const rebuilt = [];
    groupIds().forEach(g => {
        if (g === activeTab) rebuilt.push(...reordered);
        else rebuilt.push(...myPortfolio.filter(a => getAssetGroup(a) === g));
    });
    myPortfolio = rebuilt;
    persistPortfolio();
    flushCloudSave();
    renderAndCalculate();
}

function onDragStart(e) {
    if (drag) return;
    const handle = e.target.closest('.drag-handle');
    if (!handle) return;

    const card = handle.closest('.asset-card');
    if (!card) return;

    const point = getPoint(e);
    if (e.type === 'mousedown') e.preventDefault();

    drag = {
        card,
        list: card.parentElement,
        startX: point.clientX,
        startY: point.clientY,
        offsetY: point.clientY - card.getBoundingClientRect().top,
        timer: setTimeout(() => {
            if (drag && !drag.active) activateDrag({ clientX: drag.startX, clientY: drag.startY });
        }, DRAG_PRESS_MS),
        active: false
    };
}

function onDragMove(e) {
    if (!drag) return;
    const point = getPoint(e);

    if (!drag.active) {
        const dy = Math.abs(point.clientY - drag.startY);
        const dx = Math.abs(point.clientX - drag.startX);
        if (dy >= DRAG_MOVE_PX && dy > dx) {
            clearTimeout(drag.timer);
            activateDrag(point);
        }
        return;
    }

    e.preventDefault();
    drag.card.style.top = (point.clientY - drag.offsetY) + 'px';
    movePlaceholder(point.clientY);
}

function onDragEnd() {
    if (!drag) return;
    clearTimeout(drag.timer);
    if (drag.active) finishDrag();
    drag = null;
}

/* ปัดซ้าย = ตั้งค่า/ลบ · กดค้างแล้วลาก = จัดเรียง (เหมือนหน้า Watchlist) */
const RG_PRESS_MS = 380;
const RG_SLOP = 10;
function attachRowGestures(list, o) {
    let st = null;
    let openRow = null;
    let suppress = false;
    const isRow = (el) => !!el && el instanceof HTMLElement && el.matches(o.row) && el.parentElement === list;
    const rowOf = (t) => {
        const el = t?.closest?.(o.row) ?? null;
        return isRow(el) ? el : null;
    };
    const setX = (row, x, anim) => {
        const s = o.swipeEl(row);
        if (!s)
            return;
        s.style.transition = anim ? "transform .2s ease" : "none";
        s.style.transform = x ? `translateX(${x}px)` : "";
    };
    const close = () => {
        if (!openRow)
            return;
        setX(openRow, 0, true);
        openRow.classList.remove("swiped");
        openRow = null;
    };
    const start = (target, x, y) => {
        const row = rowOf(target);
        if (!row)
            return;
        suppress = false;
        // แตะปุ่มด้านหลังที่เปิดอยู่ → ปล่อยให้คลิกทำงานตามปกติ
        if (openRow === row && target.closest?.(".row-actions"))
            return;
        if (openRow && openRow !== row) {
            close();
            suppress = true;
        }
        const s = { row, x, y, mode: "idle", dx: 0, base: openRow === row ? -o.actionsWidth(row) : 0, timer: null, pending: null };
        st = s;
        if (o.canDrag()) {
            s.timer = window.setTimeout(() => {
                if (st !== s || s.mode !== "idle")
                    return;
                s.mode = "drag";
                suppress = true;
                if (openRow) {
                    setX(openRow, 0, true);
                    openRow.classList.remove("swiped");
                    openRow = null;
                }
                row.classList.add("dragging");
                navigator.vibrate?.(12);
            }, RG_PRESS_MS);
        }
    };
    /** คืนค่า true ถ้าควรกันการเลื่อนหน้า */
    const move = (x, y) => {
        const s = st;
        if (!s)
            return false;
        const dx = x - s.x, dy = y - s.y;
        if (s.mode === "idle") {
            if (Math.abs(dx) > RG_SLOP && Math.abs(dx) > Math.abs(dy) * 1.2) {
                s.mode = "swipe";
                suppress = true;
            }
            else if (Math.abs(dy) > RG_SLOP || Math.abs(dx) > RG_SLOP)
                s.mode = "scroll";
            if (s.mode !== "idle" && s.timer) {
                clearTimeout(s.timer);
                s.timer = null;
            }
        }
        if (s.mode === "swipe") {
            const w = o.actionsWidth(s.row);
            s.dx = Math.max(-w - 24, Math.min(0, s.base + dx));
            setX(s.row, s.dx, false);
            return true;
        }
        if (s.mode === "drag") {
            const row = s.row;
            if (s.pending) {
                const done = s.pending.dir === "down" ? row.previousElementSibling === s.pending.el : row.nextElementSibling === s.pending.el;
                if (done)
                    s.pending = null;
            }
            let off = y - s.y;
            if (!s.pending) {
                const next = row.nextElementSibling, prev = row.previousElementSibling;
                if (isRow(next) && off > next.offsetHeight / 2) {
                    s.y += next.offsetHeight;
                    off -= next.offsetHeight;
                    s.pending = { el: next, dir: "down" };
                    o.onCross(row, next, "down");
                }
                else if (isRow(prev) && off < -prev.offsetHeight / 2) {
                    s.y -= prev.offsetHeight;
                    off += prev.offsetHeight;
                    s.pending = { el: prev, dir: "up" };
                    o.onCross(row, prev, "up");
                }
            }
            row.style.transform = `translateY(${off}px)`;
            return true;
        }
        return false;
    };
    const end = () => {
        const s = st;
        st = null;
        if (!s)
            return;
        if (s.timer)
            clearTimeout(s.timer);
        if (s.mode === "swipe") {
            const w = o.actionsWidth(s.row);
            const open = s.dx < -w / 2;
            setX(s.row, open ? -w : 0, true);
            if (open) {
                openRow = s.row;
                s.row.classList.add("swiped");
            }
            else {
                s.row.classList.remove("swiped");
                if (openRow === s.row)
                    openRow = null;
            }
        }
        else if (s.mode === "drag") {
            s.row.classList.remove("dragging");
            s.row.style.transform = "";
            o.onDrop?.(s.row);
        }
    };
    const onTouchStart = (e) => { if (e.touches.length === 1)
        start(e.target, e.touches[0].clientX, e.touches[0].clientY); };
    const onTouchMove = (e) => { if (st && e.touches.length === 1 && move(e.touches[0].clientX, e.touches[0].clientY) && e.cancelable)
        e.preventDefault(); };
    const onMouseDown = (e) => { if (e.button === 0)
        start(e.target, e.clientX, e.clientY); };
    const onMouseMove = (e) => { if (st && move(e.clientX, e.clientY))
        e.preventDefault(); };
    const onClickCapture = (e) => {
        const row = rowOf(e.target);
        if (suppress) {
            suppress = false;
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        if (openRow && !(row === openRow && e.target.closest?.(".row-actions"))) {
            close();
            e.preventDefault();
            e.stopPropagation();
        }
    };
    const onContext = (e) => { if (rowOf(e.target))
        e.preventDefault(); };
    const onDocDown = (e) => { if (openRow && !openRow.contains(e.target))
        close(); };
    list.addEventListener("touchstart", onTouchStart, { passive: true });
    list.addEventListener("touchmove", onTouchMove, { passive: false });
    list.addEventListener("touchend", end);
    list.addEventListener("touchcancel", end);
    list.addEventListener("mousedown", onMouseDown);
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", end);
    list.addEventListener("click", onClickCapture, true);
    list.addEventListener("contextmenu", onContext);
    document.addEventListener("touchstart", onDocDown, { passive: true });
    document.addEventListener("mousedown", onDocDown);
    return () => {
        list.removeEventListener("touchstart", onTouchStart);
        list.removeEventListener("touchmove", onTouchMove);
        list.removeEventListener("touchend", end);
        list.removeEventListener("touchcancel", end);
        list.removeEventListener("mousedown", onMouseDown);
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", end);
        list.removeEventListener("click", onClickCapture, true);
        list.removeEventListener("contextmenu", onContext);
        document.removeEventListener("touchstart", onDocDown);
        document.removeEventListener("mousedown", onDocDown);
    };
}

function persistOrderFromDom(list) {
    const reordered = [...list.querySelectorAll('.asset-card')].map(c => myPortfolio[parseInt(c.dataset.index)]).filter(Boolean);
    if (reordered.length !== myPortfolio.length) return;
    myPortfolio = reordered;
    persistPortfolio();
    flushCloudSave();
    renderAndCalculate();
}

(function initRowGestures() {
    const list = document.getElementById('assets-list');
    attachRowGestures(list, {
        row: '.asset-card',
        swipeEl: card => card.querySelector('.cr-row'),
        actionsWidth: card => card.querySelector('.row-actions')?.offsetWidth || 148,
        canDrag: () => sortMode === 'manual' && list.querySelectorAll('.asset-card').length > 1,
        onCross: (card, neighbor, dir) => {
            if (dir === 'down') list.insertBefore(neighbor, card);
            else list.insertBefore(card, neighbor);
        },
        onDrop: () => persistOrderFromDom(list)
    });
})();

(function initDragSort() {
    const list = document.getElementById('assets-list');
    list.addEventListener('touchstart', onDragStart, { passive: false });
    list.addEventListener('mousedown', onDragStart);
    document.addEventListener('touchmove', onDragMove, { passive: false });
    document.addEventListener('mousemove', onDragMove);
    document.addEventListener('touchend', onDragEnd);
    document.addEventListener('touchcancel', onDragEnd);
    document.addEventListener('mouseup', onDragEnd);
    list.addEventListener('contextmenu', e => {
        if (/** @type {Element} */ (e.target).closest('.drag-handle')) e.preventDefault();
    });
})();

/* Drag to reorder groups (≡ in settings) */
let groupDrag = null;

function activateGroupDrag(point) {
    if (!groupDrag || groupDrag.active) return;
    const { card, list } = groupDrag;
    const rect = card.getBoundingClientRect();
    groupDrag.active = true;
    groupDrag.placeholder = document.createElement('div');
    groupDrag.placeholder.className = 'group-drag-placeholder';
    groupDrag.placeholder.style.height = rect.height + 'px';
    list.insertBefore(groupDrag.placeholder, card);
    card.classList.add('drag-float');
    card.style.width = rect.width + 'px';
    card.style.left = rect.left + 'px';
    card.style.top = (point.clientY - groupDrag.offsetY) + 'px';
    list.classList.add('drag-active');
    document.body.classList.add('drag-active');
    if (navigator.vibrate) navigator.vibrate(15);
}

function moveGroupPlaceholder(clientY) {
    const rows = [...groupDrag.list.querySelectorAll('.group-allocation-row')];
    for (const row of rows) {
        if (row === groupDrag.card) continue;
        const rect = row.getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) {
            groupDrag.list.insertBefore(groupDrag.placeholder, row);
            return;
        }
    }
    groupDrag.list.appendChild(groupDrag.placeholder);
}

function finishGroupDrag() {
    if (!groupDrag.active) return;
    const { card, list, placeholder } = groupDrag;
    list.insertBefore(card, placeholder);
    placeholder.remove();
    card.classList.remove('drag-float');
    card.removeAttribute('style');
    list.classList.remove('drag-active');
    document.body.classList.remove('drag-active');
    const rows = [...list.querySelectorAll('.group-allocation-row')];
    portfolioGroups = rows.map(r => getGroupMeta(r.dataset.groupId)).filter(Boolean);
    savePortfolioGroups();
    sortPortfolioByGroup();
    persistPortfolio();
    rebuildTabBar();
    const { totalValue, totalTarget } = computePortfolio();
    updateSummary(totalValue, totalTarget);
    renderAndCalculate();
    flushCloudSave();
}

function onGroupDragStart(e) {
    if (groupDrag || drag) return;
    const handle = e.target.closest('.group-drag-handle');
    if (!handle) return;
    const row = handle.closest('.group-allocation-row');
    const list = document.getElementById('group-allocation-list');
    if (!row || !list) return;
    const point = getPoint(e);
    if (e.type === 'mousedown') e.preventDefault();
    groupDrag = {
        card: row,
        list,
        startX: point.clientX,
        startY: point.clientY,
        offsetY: point.clientY - row.getBoundingClientRect().top,
        timer: setTimeout(() => {
            if (groupDrag && !groupDrag.active) {
                activateGroupDrag({ clientX: groupDrag.startX, clientY: groupDrag.startY });
            }
        }, DRAG_PRESS_MS),
        active: false
    };
}

function onGroupDragMove(e) {
    if (!groupDrag) return;
    const point = getPoint(e);
    if (!groupDrag.active) {
        const dy = Math.abs(point.clientY - groupDrag.startY);
        const dx = Math.abs(point.clientX - groupDrag.startX);
        if (dy >= DRAG_MOVE_PX && dy > dx) {
            clearTimeout(groupDrag.timer);
            activateGroupDrag(point);
        }
        return;
    }
    e.preventDefault();
    groupDrag.card.style.top = (point.clientY - groupDrag.offsetY) + 'px';
    moveGroupPlaceholder(point.clientY);
}

function onGroupDragEnd() {
    if (!groupDrag) return;
    clearTimeout(groupDrag.timer);
    if (groupDrag.active) finishGroupDrag();
    groupDrag = null;
}

(function initGroupDragSort() {
    document.addEventListener('touchstart', onGroupDragStart, { passive: false });
    document.addEventListener('mousedown', onGroupDragStart);
    document.addEventListener('touchmove', onGroupDragMove, { passive: false });
    document.addEventListener('mousemove', onGroupDragMove);
    document.addEventListener('touchend', onGroupDragEnd);
    document.addEventListener('touchcancel', onGroupDragEnd);
    document.addEventListener('mouseup', onGroupDragEnd);
})();

/* PWA */
let deferredPrompt;
const btnInstall = document.getElementById('btn-install');

window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    btnInstall.classList.add('visible');
});

btnInstall.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    btnInstall.classList.remove('visible');
});
