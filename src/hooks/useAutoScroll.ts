"use client";
/* แถบวิ่งเอง (แบบข่าววิ่ง) ใช้ร่วมกัน: หน้าข่าวเด่น (สินทรัพย์หลัก) · การ์ด "วันนี้ทำอะไรดี"
 * ต้องเรนเดอร์รายการซ้ำต่อกันอย่างน้อย 2 ชุด · count = จำนวนชิ้นต่อ 1 ชุด */
import { useEffect, type RefObject } from "react";

const SPEED = 28;          // px/วินาที
const RESUME_MS = 2500;    // ปล่อยมือแล้วรอเท่านี้ก่อนวิ่งต่อ

/** วิ่งเอง: เลื่อน scrollLeft ทีละนิด · รายการซ้ำ 2 ชุด → ถึงครึ่งแล้วกระโดดกลับ (ต่อเนื่องไม่สะดุด) */
export function useAutoScroll(ref: RefObject<HTMLDivElement | null>, count: number) {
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
  }, [ref, count]);
}
