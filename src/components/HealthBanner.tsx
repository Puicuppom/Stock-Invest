"use client";
import { useEffect, useState } from "react";

type Down = { id: string; name: string; detail: string | null };

/** แถบเตือนบนสุดเมื่อแหล่งข้อมูลมีปัญหา (ผลเช็คจากรอบแจ้งเตือน) · ปิดได้ · เช็คใหม่ทุก 10 นาที */
export default function HealthBanner() {
  const [down, setDown] = useState<Down[]>([]);
  const [hidden, setHidden] = useState("");
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      fetch("/api/health", { cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then(j => {
        if (!alive || !j) return;
        try { setHidden(sessionStorage.getItem("healthHide") ?? ""); } catch { /* ignore */ }
        // NAV กองทุนค้าง: บอกที่แถวกองทุนในหน้าปรับพอร์ตแล้ว (❗ + วันที่) ไม่ต้องขึ้นแถบบนสุดให้รก
        setDown(Array.isArray(j.down) ? j.down.filter((d: Down) => d.id !== "fund") : []);
      }).catch(() => {});
    };
    const t = window.setTimeout(load, 3000);
    const iv = window.setInterval(load, 10 * 60_000);
    return () => { alive = false; window.clearTimeout(t); window.clearInterval(iv); };
  }, []);
  const sig = down.map(d => d.id).join(",");
  if (!down.length || hidden === sig) return null;
  return (
    <div className="health-banner" role="status">
      <span>⚠️ {down.map(d => d.name).join(" · ")} มีปัญหา · ตัวเลขที่เห็นอาจเป็นข้อมูลล่าสุดที่จำไว้</span>
      <button type="button" aria-label="ปิด" onClick={() => { setHidden(sig); try { sessionStorage.setItem("healthHide", sig); } catch { /* ignore */ } }}>✕</button>
    </div>
  );
}
