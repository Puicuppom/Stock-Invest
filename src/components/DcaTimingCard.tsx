"use client";
import type { DcaTiming } from "@/lib/dca-timing";

const sgn = (v: number, d = 2) => `${v >= 0 ? "+" : ""}${v.toFixed(d)}%`;

/** พฤติกรรมราคา: วันไหน/ช่วงไหนของเดือน มักซื้อได้ถูกกว่า */
export default function DcaTimingCard({ t, market }: { t: DcaTiming; market: "US" | "TH" }) {
  const maxW = Math.max(...t.weekdays.map(w => Math.abs(w.diffPct)), 0.01);
  const small = Math.abs(t.bestDay.diffPct - t.worstDay.diffPct) < 0.3 && t.spreadPct < 1;
  return (
    <details className="dc-card fold">
      <summary className="fold-head">
        <span className="fold-title">📅 DCA วันไหนดี</span>
        <span className="fold-val">{small ? "วันไหนก็ได้" : `${t.bestDay.label} · ${t.bestMonth.label.replace(/\s*\(.*\)/, "")}`}</span>
        <i className="fold-caret" aria-hidden="true" />
      </summary>
      <ul className="dc-week" aria-label="ราคาแต่ละวันเทียบค่าเฉลี่ยสัปดาห์">
        {t.weekdays.map(w => (
          <li key={w.day} className={w.day === t.bestDay.day ? "best" : ""}>
            <span className="dc-bar"><i className={w.diffPct <= 0 ? "cheap" : "dear"} style={{ height: `${Math.max(8, (Math.abs(w.diffPct) / maxW) * 100)}%` }} /></span>
            <b>{w.label.slice(0, 2)}</b>
            <small>{sgn(w.diffPct)}</small>
          </li>
        ))}
      </ul>
      <ul className="dc-month">
        {t.months.map(m => (
          <li key={m.key} className={m.key === t.bestMonth.key ? "best" : ""}>
            <span>{m.label}</span>
            <b>{sgn(m.vsMonthStartPct, 1)}</b>
          </li>
        ))}
      </ul>
      <p className="dc-note">ย้อนหลัง {t.years} ปี · ติดลบ = ถูกกว่า{market === "US" ? " · เวลาสหรัฐ" : ""}</p>
    </details>
  );
}
