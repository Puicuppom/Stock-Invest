"use client";
import { useEffect, useState } from "react";
import { TODAY_KEY, type TodayView } from "@/lib/today-view";
import Image from "next/image";
import { mascotSrc } from "@/lib/mascot";

/** การ์ตูนแพะผ่านจอ วันละครั้ง: พอร์ตขึ้นแรง = แพะขี่จรวด 🚀 · ลงแรง = แพะกางร่มกลางฝน ☔
 * อ่าน % ทั้งพอร์ตจาก todayPlan:v1 (หน้า Watchlist/ปรับพอร์ตคำนวณให้) · ปิดเองถ้าเครื่องตั้งลดการเคลื่อนไหว */
const UP = 2, DOWN = -2;
type Mood = { kind: "up" | "down"; pct: number };

export default function MoodFx() {
  const [mood, setMood] = useState<Mood | null>(null);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
    const check = (v: TodayView | null) => {
      const p = v?.glance?.dayPct;
      if (p == null || !Number.isFinite(p) || (p < UP && p > DOWN)) return;
      const kind = p >= UP ? "up" : "down";
      const key = `moodFx:${day}:${kind}`;
      try { if (localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch { return; }
      setMood({ kind, pct: p });
    };
    const read = () => { try { check(JSON.parse(localStorage.getItem(TODAY_KEY) || "null")); } catch { /* ignore */ } };
    const t = window.setTimeout(read, 1500);
    let bc: BroadcastChannel | null = null;
    try { bc = new BroadcastChannel("investpui-today"); bc.onmessage = e => check(e.data as TodayView); } catch { /* ignore */ }
    const onStore = (e: StorageEvent) => { if (e.key === TODAY_KEY) read(); };
    window.addEventListener("storage", onStore);
    return () => { window.clearTimeout(t); bc?.close(); window.removeEventListener("storage", onStore); };
  }, []);
  useEffect(() => { if (!mood) return; const t = window.setTimeout(() => setMood(null), 4200); return () => window.clearTimeout(t); }, [mood]);
  if (!mood) return null;
  const pct = `${mood.pct > 0 ? "+" : ""}${mood.pct.toFixed(2)}%`;
  return (
    <div className={`mfx mfx-${mood.kind}`} aria-live="polite" onClick={() => setMood(null)}>
      {mood.kind === "up" ? (
        <>
          {Array.from({ length: 14 }, (_, i) => <i key={i} className="mfx-star" style={{ left: `${(i * 37) % 100}%`, top: `${(i * 53) % 90}%`, animationDelay: `${(i % 7) * 0.15}s` }}>✦</i>)}
          <div className="mfx-rocket"><Image className="mfx-body" src={mascotSrc("up")} alt="" width={150} height={157} unoptimized /></div>
          <p className="mfx-msg">พอร์ต {pct} วันนี้<br /><small>ขึ้นยานไปดวงจันทร์! 🌕</small></p>
        </>
      ) : (
        <>
          
          {Array.from({ length: 22 }, (_, i) => <i key={i} className="mfx-drop" style={{ left: `${(i * 41) % 100}%`, animationDelay: `${(i % 8) * 0.12}s` }} />)}
          <Image className="mfx-umbrella" src={mascotSrc("down")} alt="" width={150} height={168} unoptimized />
          <p className="mfx-msg">พอร์ต {pct} วันนี้<br /><small>ฝนตกเดี๋ยวก็หยุด · ใจเย็น ถือตามแผน ☕</small></p>
        </>
      )}
    </div>
  );
}
