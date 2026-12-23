"use client";
import { useState } from "react";
import type React from "react";
import { scoreGroups, type StockScore } from "@/lib/stock-score";

/** คะแนนหุ้น 1–10 · แตะเพื่อดูว่าได้คะแนนจากมุมไหนบ้าง */
/** onJump: แตะหัวข้อคะแนน → เลื่อนไปส่วนที่อธิบายหัวข้อนั้นในหน้า */
export default function ScoreCard({ s, onJump }: { s: StockScore; onJump?: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const deg = (s.score / 10) * 360;
  return (
    <section className={`sc-card sc-${s.tone}`}>
      <button type="button" className="sc-main" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className="sc-ring" style={{ "--deg": `${deg}deg` } as React.CSSProperties}>
          <span className="sc-num"><b>{s.score.toFixed(1)}</b><small>/10</small></span>
        </span>
        <span className="sc-text">
          <small>คะแนนหุ้น</small>
          <b>{s.label}</b>
          <em>{open ? "ซ่อน" : "แตะดูที่มา · ไปยังแต่ละหัวข้อ"}</em>
        </span>
      </button>
      {open && (
        <ul className="sc-parts">
          {scoreGroups(s).filter(g => g.parts.length).map(g => (
            <li key={g.id} className="sc-group">
              <button type="button" className="sc-ghead" onClick={() => onJump?.(g.id)} disabled={!onJump}>
                <span>{g.icon} {g.label}</span>
                {g.score != null && <b>{g.score.toFixed(1)}</b>}
                {onJump && <span className="sc-go" aria-hidden="true">›</span>}
              </button>
              <ul>
                {g.parts.map(p => (
                  <li key={p.id}>
                    <button type="button" className="sc-row" onClick={() => onJump?.(p.id)} disabled={!onJump}>
                      <span className="sc-pl"><b>{p.label}</b><small>{p.note}</small></span>
                      <span className="sc-bar" aria-hidden="true"><i style={{ width: `${p.score * 10}%` }} /></span>
                      <span className="sc-pv">{p.score.toFixed(1)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
          <li className="sc-foot">น้ำหนัก: เทคนิค 55% (กราฟ 30 · แนวโน้ม 15 · ทุนคนส่วนใหญ่ 10) · พื้นฐาน 45% (ราคาเทียบอดีต 20 · ผลประกอบการ 15 · นักวิเคราะห์ 10) · ใช้ช่วยคิด ไม่ใช่คำแนะนำ</li>
        </ul>
      )}
    </section>
  );
}
