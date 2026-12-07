"use client";
/* แถบสินทรัพย์หลักบนหน้าข่าวเด่น: วิ่งเองวนไม่สิ้นสุด · ปัด/ลากเมาส์/หมุนล้อเลื่อนเองได้ (หยุดวิ่งชั่วครู่)
 * ราคา + เปลี่ยนแปลง + เส้นกราฟวันนี้ (เส้นประ = ราคาปิดก่อนหน้า) */
import { useEffect, useMemo, useRef } from "react";
import { useStoredValue, writeStored } from "@/hooks/useClientStore";
import type { MarketItem } from "@/lib/markets";

const KEY = "markets:v1";

function Spark({ pts, up }: { pts: number[]; up: boolean }) {
  if (pts.length < 3) return null;
  const W = 64, H = 26, lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || 1;
  const x = (i: number) => ((i - 1) / Math.max(1, pts.length - 2)) * W, y = (v: number) => 2 + (1 - (v - lo) / span) * (H - 4);
  const line = pts.slice(1).map((v, i) => `${i ? "L" : "M"}${x(i + 1).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  return (
    <svg className={`mk-spark ${up ? "up" : "down"}`} width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <line x1={0} x2={W} y1={y(pts[0])} y2={y(pts[0])} className="base" />
      <path d={`${line} L${W} ${H} L0 ${H} Z`} className="fill" />
      <path d={line} className="line" />
    </svg>
  );
}

const fmt = (it: MarketItem) => {
  const n = it.price.toLocaleString("en-US", { minimumFractionDigits: it.digits, maximumFractionDigits: it.digits });
  return it.unit === "%" ? `${n}%` : it.unit === "฿" ? `฿${n}` : it.unit === "$" ? `$${n}` : n;
};

const SPEED = 28;          // px/วินาที
const RESUME_MS = 2500;    // ปล่อยมือแล้วรอเท่านี้ก่อนวิ่งต่อ

/** วิ่งเอง: เลื่อน scrollLeft ทีละนิด · รายการซ้ำ 2 ชุด → ถึงครึ่งแล้วกระโดดกลับ (ต่อเนื่องไม่สะดุด) */
function useAutoScroll(ref: React.RefObject<HTMLDivElement | null>, count: number) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !count) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let pos = el.scrollLeft, last = 0, raf = 0, holdUntil = 0, down = false, dragX = 0, dragStart = 0, moved = false;
    const hold = () => { holdUntil = performance.now() + RESUME_MS; };
    // ระยะ 1 รอบ = จากการ์ดแรกของชุดแรก ถึงการ์ดแรกของชุดที่ 2 (รวมช่องไฟพอดี → กระโดดกลับแล้วภาพเหมือนเดิมเป๊ะ)
    const period = () => { const a = el.children[0] as HTMLElement | undefined, b = el.children[count] as HTMLElement | undefined; return a && b ? b.offsetLeft - a.offsetLeft : 0; };
    const wrap = () => {
      const p = period();
      if (p <= 0) return;
      if (el.scrollLeft >= p) el.scrollLeft -= p;
      else if (el.scrollLeft <= 0) el.scrollLeft += p;
      pos = el.scrollLeft;
    };
    const tick = (t: number) => {
      const dt = last ? Math.min(100, t - last) : 0;
      last = t;
      if (!down && t > holdUntil && document.visibilityState === "visible") {
        pos += (SPEED * dt) / 1000;
        el.scrollLeft = pos;
        if (el.scrollLeft >= period()) wrap();
      }
      raf = requestAnimationFrame(tick);
    };
    // นิ้ว/ทัชแพด: เบราว์เซอร์เลื่อนเอง เราแค่หยุดวิ่งแล้วจำตำแหน่ง
    const onTouch = () => { hold(); };
    // ตำแหน่งเปลี่ยนไม่ใช่เพราะเราเลื่อน (ปัดนิ้ว/เลื่อนต่อจากแรงปัด) → หยุดวิ่งต่ออีกพัก แล้วจำตำแหน่งใหม่
    const onScroll = () => { if (Math.abs(el.scrollLeft - pos) > 2) { hold(); wrap(); } };
    // ล้อเมาส์แนวตั้งบนแถบ → เลื่อนแนวนอน
    const onWheel = (e: WheelEvent) => {
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!d) return;
      e.preventDefault();
      el.scrollLeft += d; wrap(); hold();
    };
    // ลากด้วยเมาส์
    const onDown = (e: PointerEvent) => { if (e.pointerType !== "mouse" || e.button !== 0) { hold(); return; } down = true; moved = false; dragX = e.clientX; dragStart = el.scrollLeft; el.classList.add("is-drag"); };
    const onMove = (e: PointerEvent) => { if (!down) return; const dx = e.clientX - dragX; if (Math.abs(dx) > 3) moved = true; el.scrollLeft = dragStart - dx; wrap(); dragStart = el.scrollLeft + dx; };
    const onUp = () => { if (!down) return; down = false; el.classList.remove("is-drag"); hold(); };
    const onClick = (e: MouseEvent) => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } };
    const onEnter = () => hold();
    el.addEventListener("touchstart", onTouch, { passive: true });
    el.addEventListener("touchmove", onTouch, { passive: true });
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    el.addEventListener("click", onClick, true);
    el.addEventListener("mouseenter", onEnter);
    el.addEventListener("mousemove", onEnter);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("touchstart", onTouch); el.removeEventListener("touchmove", onTouch);
      el.removeEventListener("scroll", onScroll); el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown); window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp);
      el.removeEventListener("click", onClick, true); el.removeEventListener("mouseenter", onEnter); el.removeEventListener("mousemove", onEnter);
    };
  }, [ref, enabled]);
}

export default function MarketStrip() {
  const raw = useStoredValue(KEY);
  const items = useMemo<MarketItem[]>(() => { try { return (JSON.parse(raw || "null")?.items as MarketItem[]) ?? []; } catch { return []; } }, [raw]);
  const stripRef = useRef<HTMLDivElement>(null);
  useAutoScroll(stripRef, items.length);

  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      fetch("/api/markets").then(r => (r.ok ? r.json() : null)).then(j => { if (alive && j?.items?.length) writeStored(KEY, JSON.stringify(j)); }).catch(() => {});
    };
    load();
    const t = window.setInterval(load, 60_000);   // ข้อมูลหน่วงอยู่แล้ว (CDN 1 นาที) ถี่กว่านี้ไม่ได้อะไร
    document.addEventListener("visibilitychange", load);
    return () => { alive = false; window.clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, []);

  if (!items.length) {
    return <div className="mk-strip" aria-busy="true">{Array.from({ length: 4 }, (_, i) => <div key={i} className="mk-card"><i className="sk" style={{ display: "block", height: 58, borderRadius: 10 }} /></div>)}</div>;
  }
  return (
    <div className="mk-strip is-ticker" role="list" aria-label="สินทรัพย์หลัก" ref={stripRef}>
      {/* ซ้ำ 2 ชุดให้วนต่อเนื่อง · ชุดที่ 2 ซ่อนจากโปรแกรมอ่านหน้าจอ */}
      {[...items, ...items].map((it, i) => {
        const up = it.change >= 0;
        const ch = Math.abs(it.change).toLocaleString("en-US", { minimumFractionDigits: it.digits, maximumFractionDigits: it.digits });
        return (
          <div key={`${it.id}-${i}`} className="mk-card" role="listitem" aria-hidden={i >= items.length || undefined}>
            <span className="mk-name">{it.name}</span>
            <span className="mk-row">
              <span className="mk-vals">
                <b>{fmt(it)}</b>
                <em className={up ? "up" : "down"}>{up ? "+" : "−"}{ch} {up ? "+" : ""}{it.changePercent.toFixed(2)}%</em>
              </span>
              <Spark pts={it.spark} up={up} />
            </span>
          </div>
        );
      })}
    </div>
  );
}
