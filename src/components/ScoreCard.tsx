"use client";
import { useState } from "react";
import type { StockScore } from "@/lib/stock-score";

/** คะแนนหุ้น 1–10 · แตะเพื่อดูว่าได้คะแนนจากมุมไหนบ้าง */
export default function ScoreCard({ s }: { s: StockScore }) {
  const [open, setOpen] = useState(false);
  const deg = (s.score / 10) * 360;
  return (
    <section className={`sc-card sc-${s.tone}`}>
      <button type="button" className="sc-main" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className="sc-ring" style={{ background: `conic-gradient(var(--sc-col) ${deg}deg, color-mix(in srgb, var(--sc-col) 14%, transparent) 0)` }}>
          <span className="sc-num"><b>{s.score.toFixed(1)}</b><small>/10</small></span>
        </span>
        <span className="sc-text">
          <small>คะแนนหุ้น</small>
          <b>{s.label}</b>
          <em>{open ? "ซ่อนรายละเอียด" : `รวม ${s.parts.length} มุม · แตะดูที่มา`}</em>
        </span>
      </button>
      {open && (
        <ul className="sc-parts">
          {s.parts.map(p => (
            <li key={p.id}>
              <span className="sc-pl"><b>{p.label}</b><small>{p.note}</small></span>
              <span className="sc-bar" aria-hidden="true"><i style={{ width: `${p.score * 10}%` }} /></span>
              <span className="sc-pv">{p.score.toFixed(1)}</span>
            </li>
          ))}
          <li className="sc-foot">คะแนนรวมแบบถ่วงน้ำหนัก: กราฟ 30% · ราคาเทียบอดีต 20% · แนวโน้ม 15% · ผลประกอบการ 15% · นักวิเคราะห์ 10% · ทุนคนส่วนใหญ่ 10% · ใช้ช่วยคิด ไม่ใช่คำแนะนำการลงทุน</li>
        </ul>
      )}
    </section>
  );
}
