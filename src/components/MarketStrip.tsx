"use client";
/* แถบสินทรัพย์หลักบนหน้าข่าวเด่น: วิ่งเองวนไม่สิ้นสุด · ปัด/ลากเมาส์/หมุนล้อเลื่อนเองได้ (หยุดวิ่งชั่วครู่)
 * ราคา + เปลี่ยนแปลง + เส้นกราฟวันนี้ (เส้นประ = ราคาปิดก่อนหน้า) */
import { useEffect, useMemo, useRef } from "react";
import { useAutoScroll } from "@/hooks/useAutoScroll";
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
      <path d={line} className="line" pathLength={1} />
    </svg>
  );
}

const fmt = (it: MarketItem) => {
  const n = it.price.toLocaleString("en-US", { minimumFractionDigits: it.digits, maximumFractionDigits: it.digits });
  return it.unit === "%" ? `${n}%` : it.unit === "฿" ? `฿${n}` : it.unit === "$" ? `$${n}` : n;
};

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
