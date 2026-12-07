"use client";
import { useState } from "react";
import type { StockData } from "@/lib/types";
import { patternCandles, type CandlePattern } from "@/lib/candle-patterns";

const SIDE = { bull: { dot: "🟢", word: "สัญญาณขึ้น" }, bear: { dot: "🔴", word: "สัญญาณลง" }, neutral: { dot: "⚪", word: "ลังเล" } } as const;
const ICON = { yes: "✓", no: "✗", wait: "⏳" } as const;
const agoText = (n: number) => (n === 0 ? "วันล่าสุด" : n === 1 ? "เมื่อวาน" : `${n} วันก่อน`);
const starsText = (s: number) => "★".repeat(s) + "☆".repeat(3 - s);

/** แท่งเทียนจิ๋วจากราคาจริง: แท่งในรูปแบบสีเต็ม · 2 แท่งก่อนหน้าจาง (บริบท) */
function Mini({ data, p }: { data: StockData; p: CandlePattern }) {
  const { candles, from } = patternCandles(data, p);
  const hi = Math.max(...candles.map(c => c.high)), lo = Math.min(...candles.map(c => c.low));
  const H = 40, W = candles.length * 11, y = (v: number) => 2 + ((hi - v) / (hi - lo || 1)) * (H - 4);
  return (
    <svg className="cp-mini" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {candles.map((c, i) => {
        const x = i * 11 + 5.5, up = c.close >= c.open;
        const top = y(Math.max(c.open, c.close)), bot = y(Math.min(c.open, c.close));
        return (
          <g key={c.date} className={`${up ? "up" : "down"}${i < from ? " ctx" : ""}`}>
            <line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} />
            <rect x={x - 3.5} y={top} width={7} height={Math.max(1.5, bot - top)} rx={1} />
          </g>
        );
      })}
    </svg>
  );
}

/** การ์ดแท่งเทียน: รูปแบบที่น่าเชื่อที่สุดใน 5 วันล่าสุด บรรทัดเดียว · แตะดูเหตุผล/รูปแบบอื่น */
export default function CandlePatternCard({ data, patterns }: { data: StockData; patterns: CandlePattern[] }) {
  const [open, setOpen] = useState(false);
  const top = patterns[0];
  if (!top) {
    return (
      <section className="cp-card is-none">
        <div className="cp-head"><span className="cp-title">🕯️ แท่งเทียน</span><span className="cp-none">5 วันล่าสุดยังไม่มีรูปแบบชัด</span></div>
      </section>
    );
  }
  const s = SIDE[top.side];
  return (
    <section className={`cp-card side-${top.side}`}>
      <button type="button" className="cp-head" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <Mini data={data} p={top} />
        <span className="cp-main">
          <b>{s.dot} {top.meaning}</b>
          <small>{top.name} <i>({top.en})</i> · {agoText(top.ago)}</small>
        </span>
        <span className="cp-stars" aria-label={`ความน่าเชื่อ ${top.stars} จาก 3`}>{starsText(top.stars)}</span>
      </button>
      {top.side !== "neutral" && (
        <ul className="cp-checks" aria-label="บริบท">
          {top.checks.map(c => <li key={c.id} className={`st-${c.state}`}>{ICON[c.state]} {c.label}</li>)}
        </ul>
      )}
      {open && (
        <div className="cp-more">
          {patterns.slice(1, 4).map(p => (
            <p key={p.id + p.date}><b>{SIDE[p.side].dot} {p.name}</b> <span className="cp-dim">{p.en} · {agoText(p.ago)} · {starsText(p.stars)}</span><br />{p.meaning}</p>
          ))}
          <p className="cp-note">★ มาจากบริบท ไม่ใช่ชื่อรูปแบบ: เกิดถูกจังหวะ (หลังขาลง/ขึ้น) · ที่แนวรับ/ต้าน · วอลุ่มหนุน · วันถัดไปยืนยัน — ครบ 3 ข้อขึ้นไป = ★★★ · แท่งเทียนเป็นเครื่องช่วยดู ไม่ใช่คำแนะนำซื้อขาย</p>
        </div>
      )}
    </section>
  );
}
