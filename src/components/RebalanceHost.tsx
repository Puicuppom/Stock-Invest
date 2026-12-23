"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useHydrated } from "@/hooks/useClientStore";

/** หน้าปรับพอร์ต (iframe) ค้างไว้ตลอด ไม่โหลดใหม่ทุกครั้งที่เปลี่ยนแท็บ → สลับหน้าทันที
 * โหลดล่วงหน้าตอนเครื่องว่างหลังเปิดหน้าอื่น · ตอนอยู่หน้าปรับพอร์ต วางทับช่อง .rebalance-slot พอดี */
export default function RebalanceHost() {
  const path = usePathname();
  const router = useRouter();
  // หน้าปรับพอร์ต (iframe) กดโลโก้หุ้น → เปิดหน้าวิเคราะห์หุ้นตัวนั้น แบบไม่โหลดเว็บใหม่
  useEffect(() => {
    const w = window as Window & { __investpuiOpen?: (id: string) => void; __investpuiPendingOpen?: string };
    // ฝากรหัสหุ้นไว้ก่อน: ตอนเปลี่ยนหน้าแบบไม่โหลดใหม่ URL ยังไม่อัปเดตตอนหน้าแรกเรนเดอร์ → อ่าน ?open= ไม่เจอ
    w.__investpuiOpen = id => { w.__investpuiPendingOpen = id; router.push(`/?open=${encodeURIComponent(id)}`); };
    return () => { delete w.__investpuiOpen; };
  }, [router]);
  const active = path === "/rebalance";
  // ฝั่งเซิร์ฟเวอร์/ตอน hydrate ยังไม่วาด (ไม่มี window) · เปิดหน้าปรับพอร์ตครั้งแรกหรือโหลดล่วงหน้าแล้ว = ค้างไว้ตลอด
  const hydrated = useHydrated();
  const [kept, setKept] = useState(false);
  if (active && !kept) setKept(true);
  const mounted = hydrated && (active || kept);
  const [rect, setRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  // บอก iframe ว่ากำลังแสดงอยู่ไหม → หยุดดึงราคาตอนซ่อน
  const tell = () => { try { frameRef.current?.contentWindow?.postMessage({ rbActive: active }, window.location.origin); } catch { /* ignore */ } };
  useEffect(tell);

  useEffect(() => {
    if (kept) return;
    // โหมดประหยัดเน็ต (Data Saver) หรือเน็ตช้า → ไม่โหลดล่วงหน้า (โหลดตอนกดเข้าหน้าปรับพอร์ตแทน)
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? "")) return;
    // โหลดล่วงหน้าเมื่อเครื่องว่าง (ไม่แย่งหน้าแรก)
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const t = window.setTimeout(() => { if (ric) ric(() => setKept(true), { timeout: 4000 }); else setKept(true); }, 3500);
    return () => window.clearTimeout(t);
  }, [kept]);

  // ตามตำแหน่ง/ขนาดของช่องในหน้า
  useLayoutEffect(() => {
    if (!active) return;
    let raf = 0;
    const sync = () => {
      const slot = document.querySelector<HTMLElement>(".rebalance-slot");
      if (!slot) return;
      const r = slot.getBoundingClientRect();
      const next = { top: r.top, left: r.left, width: r.width, height: r.height };
      try { localStorage.setItem("rbHostRect", JSON.stringify({ ...next, vw: window.innerWidth, vh: window.innerHeight })); } catch { /* ignore */ }
      setRect(prev => prev && prev.top === r.top && prev.left === r.left && prev.width === r.width && prev.height === r.height ? prev : next);
    };
    sync();
    const slot = document.querySelector<HTMLElement>(".rebalance-slot");
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(sync); });
    if (slot) ro.observe(slot);
    ro.observe(document.documentElement);
    window.addEventListener("resize", sync);
    return () => { ro.disconnect(); window.removeEventListener("resize", sync); cancelAnimationFrame(raf); };
  }, [active]);

  useEffect(() => { const el = hostRef.current; if (el) { if (active) el.removeAttribute("inert"); else el.setAttribute("inert", ""); } }, [active, mounted]);

  if (!mounted) return null;
  // ตอนซ่อน/โหลดล่วงหน้า: ใช้ขนาดช่องครั้งล่าสุด (ขนาดเท่าตอนแสดงจริง → สลับมาแล้วไม่ต้องจัดหน้าใหม่)
  const style: React.CSSProperties = rect ?? guessRect();
  return (
    <div ref={hostRef} className={`rebalance-host${active ? " on" : ""}`} style={style} aria-hidden={!active}>
      <iframe ref={frameRef} onLoad={tell} className="rebalance-frame" src="/rebalance-app/index.html" title="ReBalance Stock — จัดการและปรับสัดส่วนพอร์ต" />
    </div>
  );
}

function guessRect(): React.CSSProperties {
  try {
    const r = JSON.parse(localStorage.getItem("rbHostRect") || "null") as { top: number; left: number; width: number; height: number; vw: number; vh: number } | null;
    if (r && r.vw === window.innerWidth && r.vh === window.innerHeight) return { top: r.top, left: r.left, width: r.width, height: r.height };
  } catch { /* ignore */ }
  const mobile = window.innerWidth < 768;
  return mobile ? { top: 16, left: 12, width: window.innerWidth - 24, height: window.innerHeight - 92 } : { top: 0, left: 0, width: "100vw", height: "100vh" };
}
