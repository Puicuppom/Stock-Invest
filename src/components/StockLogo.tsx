"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/* จำว่าโลโก้ตัวไหนเคยโหลดสำเร็จแล้ว (แชร์กับหน้าปรับพอร์ต) → ครั้งต่อไปโชว์ทันที ไม่ต้องเฟด */
const KEY = "logoSeen2";
let seen: Set<string> | null = null;
function getSeen(): Set<string> {
  if (!seen) {
    try { seen = new Set(JSON.parse(localStorage.getItem(KEY) || "[]")); } catch { seen = new Set(); }
  }
  return seen;
}
function markSeen(sym: string) {
  const s = getSeen();
  if (s.has(sym)) return;
  s.add(sym);
  try { localStorage.setItem(KEY, JSON.stringify([...s].slice(-400))); } catch { /* ignore */ }
}
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** โลโก้หุ้นจาก Financial Modeling Prep — ถ้าโหลดไม่ได้จะไม่แสดงอะไร */
export default function StockLogo({ symbol, size = 28, className = "" }: { symbol: string; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  const raw = symbol.toUpperCase().replace(/[^A-Z0-9.\-]/g, "");
  // DR ไทย (NVDA01.BK) → ใช้โลโก้หุ้นแม่
  const sym = /^([A-Z]{1,8})\d{2}(\.BK)?$/.exec(raw)?.[1] ?? raw;
  // เปลี่ยนหุ้น → ลองโหลดใหม่ (ไม่ค้างสถานะ "โหลดไม่ได้" ของตัวก่อน)
  useEffect(() => { setFailed(false); setLoaded(false); }, [sym]);
  // เคยโหลดแล้ว (อยู่ในแคชเบราว์เซอร์) → แสดงก่อนวาดจอ ไม่เห็นวงส้มแวบ
  useIsoLayoutEffect(() => { if (getSeen().has(sym)) setLoaded(true); }, [sym]);
  // รูปที่ error ก่อน React ผูก onError (ตอน hydrate) จะไม่ยิง event → เช็กเองหลัง mount
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete) { if (img.naturalWidth === 0) setFailed(true); else { setLoaded(true); markSeen(sym); } }
  }, [sym]);
  if (!sym || failed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      className={`stock-logo ${className}${loaded ? " is-loaded" : ""}`}
      src={`/api/logo/${encodeURIComponent(sym)}`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
      onLoad={() => { setLoaded(true); markSeen(sym); }}
      onError={() => setFailed(true)}
    />
  );
}
