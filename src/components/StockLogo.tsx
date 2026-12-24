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
/* โลโก้สีขาวล้วนพื้นใส (ทำมาสำหรับพื้นมืด เช่น MRVL, OKTA) วางบนวงขาวแล้วมองไม่เห็น
 * → ตรวจครั้งเดียวว่าเป็นโลโก้สว่าง แล้วใช้พื้นวงสีเข้มแทน · จำผลไว้ (แชร์กับหน้าปรับพอร์ต) */
const LIGHT_KEY = "logoLight1";
let light: Record<string, 0 | 1> | null = null;
function getLight(): Record<string, 0 | 1> {
  if (!light) { try { light = JSON.parse(localStorage.getItem(LIGHT_KEY) || "{}") || {}; } catch { light = {}; } }
  return light!;
}
export function isLightLogo(img: HTMLImageElement): boolean {
  try {
    const n = 24, c = document.createElement("canvas"); c.width = n; c.height = n;
    const x = c.getContext("2d", { willReadFrequently: true }); if (!x) return false;
    x.drawImage(img, 0, 0, n, n);
    const d = x.getImageData(0, 0, n, n).data;
    let op = 0, lum = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40) { op++; lum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; }
    // มีพื้นใสพอสมควร และส่วนที่เป็นรูปสว่างเกือบขาว
    return op > 0 && op / (n * n) < 0.85 && lum / op > 0.86;
  } catch { return false; }
}
function checkLight(sym: string, img: HTMLImageElement): boolean {
  const m = getLight();
  if (sym in m) return m[sym] === 1;
  const v = isLightLogo(img);
  m[sym] = v ? 1 : 0;
  try { localStorage.setItem(LIGHT_KEY, JSON.stringify(m)); } catch { /* ignore */ }
  return v;
}
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** โลโก้หุ้นจาก Financial Modeling Prep — ถ้าโหลดไม่ได้จะไม่แสดงอะไร */
export default function StockLogo({ symbol, size = 28, className = "", eager = false }: { symbol: string; size?: number; className?: string; eager?: boolean }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [dark, setDark] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  const raw = symbol.toUpperCase().replace(/[^A-Z0-9.\-]/g, "");
  // DR ไทย (NVDA01.BK) → ใช้โลโก้หุ้นแม่
  const sym = /^([A-Z]{1,8})\d{2}(\.BK)?$/.exec(raw)?.[1] ?? raw;
  // เปลี่ยนหุ้น → ลองโหลดใหม่ (ไม่ค้างสถานะ "โหลดไม่ได้" ของตัวก่อน) · ปรับระหว่างเรนเดอร์
  const [forSym, setForSym] = useState(sym);
  if (forSym !== sym) { setForSym(sym); setFailed(false); setLoaded(false); setDark(false); }
  // เคยโหลดแล้ว (อยู่ในแคชเบราว์เซอร์) → แสดงก่อนวาดจอ ไม่เห็นวงส้มแวบ
  useIsoLayoutEffect(() => { if (getSeen().has(sym)) setLoaded(true); if (getLight()[sym] === 1) setDark(true); }, [sym]);
  // รูปที่ error ก่อน React ผูก onError (ตอน hydrate) จะไม่ยิง event → เช็กเองหลัง mount
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete) { if (img.naturalWidth === 0) setFailed(true); else { setLoaded(true); markSeen(sym); setDark(checkLight(sym, img)); } }
  }, [sym]);
  if (!sym || failed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      className={`stock-logo ${className}${loaded ? " is-loaded" : ""}${dark ? " is-light" : ""}`}
      src={`/api/logo/${encodeURIComponent(sym)}`}
      alt=""
      width={size}
      height={size}
      loading={eager ? "eager" : "lazy"}
      referrerPolicy="no-referrer"
      onLoad={e => { setLoaded(true); markSeen(sym); setDark(checkLight(sym, e.currentTarget)); }}
      onError={() => setFailed(true)}
    />
  );
}
