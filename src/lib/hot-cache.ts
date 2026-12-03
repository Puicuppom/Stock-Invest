/* ข่าวเด่น: จำชุดล่าสุดไว้ในเครื่อง → เปิดหน้าแล้วเห็นทันที แล้วค่อยอัปเดตเงียบ ๆ */
import type { HotSection } from "@/app/api/hot/route";
import { writeStored } from "@/hooks/useClientStore";

export type HotData = { sections: HotSection[]; at: number };
export type HotMarket = "US" | "TH";
/** เซิร์ฟเวอร์จัดชุดใหม่ทุก ~10 นาที → ในเครื่องเก่ากว่านี้ค่อยโหลด */
export const HOT_FRESH_MS = 10 * 60 * 1000;
export const hotKey = (m: HotMarket) => `hot:v1:${m}`;
const key = hotKey;

export function parseHot(raw: string | null): HotData | null {
  try {
    const d = JSON.parse(raw || "null") as HotData | null;
    return d && Array.isArray(d.sections) && Number.isFinite(d.at) ? d : null;
  } catch { return null; }
}

export function readHot(m: HotMarket): HotData | null {
  try { return parseHot(localStorage.getItem(key(m))); } catch { return null; }
}

export async function fetchHot(m: HotMarket): Promise<HotData> {
  const r = await fetch(`/api/hot?market=${m}`, { signal: AbortSignal.timeout(20_000) });
  const j = await r.json();
  if (!r.ok || j.error || !Array.isArray(j.sections)) throw new Error(j.error || "โหลดไม่สำเร็จ");
  const d: HotData = { sections: j.sections, at: Number(j.at) || Date.now() };
  writeStored(key(m), JSON.stringify(d));   // หน้าข่าวเด่นที่เปิดอยู่เห็นชุดใหม่ทันที
  return d;
}

export function savedHotMarket(): HotMarket {
  try { return localStorage.getItem("hotMkt") === "TH" ? "TH" : "US"; } catch { return "US"; }
}
