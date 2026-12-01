"use client";
import { useState } from "react";
import { STAGE_INFO, type Stage } from "@/lib/stage";

/** Stage 1–4 บรรทัดเดียว · แตะดูความหมาย */
export default function StageCard({ stage, bars }: { stage: Stage; bars: number }) {
  const [open, setOpen] = useState(false);
  const info = STAGE_INFO[stage];
  return (
    <section className={`stg-card st-${stage}`}>
      <button type="button" className="stg-head" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className="stg-badge">Stage {stage}</span>
        <b className="stg-name">{info.name}</b>
        <small>{bars} วัน</small>
        <i className="fold-caret" aria-hidden="true" style={open ? { transform: "rotate(180deg)" } : undefined} />
      </button>
      <ol className="stg-bar" aria-hidden="true">
        {([1, 2, 3, 4] as Stage[]).map(s => <li key={s} className={s === stage ? "on" : ""}><span>{s}</span>{STAGE_INFO[s].name}</li>)}
      </ol>
      {open && (
        <div className="stg-more">
          <p><b>{info.tip}</b> · {info.why}</p>
          <p className="stg-note">ดูจากราคาเทียบเส้นเฉลี่ย 150 วัน (≈30 สัปดาห์) · ดูเป็นสีบนกราฟได้ที่แท็บกราฟ</p>
        </div>
      )}
    </section>
  );
}
