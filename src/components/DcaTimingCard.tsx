"use client";
import type { DcaTiming } from "@/lib/dca-timing";

const sgn = (v: number, d = 2) => `${v >= 0 ? "+" : ""}${v.toFixed(d)}%`;

/** พฤติกรรมราคา: วันไหน/ช่วงไหนของเดือน มักซื้อได้ถูกกว่า */
export default function DcaTimingCard({ t, market }: { t: DcaTiming; market: "US" | "TH" }) {
  const maxW = Math.max(...t.weekdays.map(w => Math.abs(w.diffPct)), 0.01);
  const small = Math.abs(t.bestDay.diffPct - t.worstDay.diffPct) < 0.3 && t.spreadPct < 1;
  return (
    <section className="dc-card">
      <div className="dc-head">
        <span className="dc-title">DCA วันไหนดี</span>
        <small>จากราคาย้อนหลัง {t.years} ปี</small>
      </div>
      <div className="dc-best">
        <div><small>วันในสัปดาห์</small><b>{t.bestDay.label}</b><em>ถูกกว่าเฉลี่ยสัปดาห์ {Math.abs(t.bestDay.diffPct).toFixed(2)}%</em></div>
        <div><small>ช่วงของเดือน</small><b>{t.bestMonth.label}</b><em>{t.bestMonth.vsMonthStartPct < 0 ? `ทุนถูกกว่าซื้อวันแรกของเดือน ${Math.abs(t.bestMonth.vsMonthStartPct).toFixed(1)}%` : "ใกล้เคียงซื้อวันแรกของเดือน"}</em></div>
      </div>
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
      <p className="dc-note">
        {small ? "ต่างกันน้อยมาก → วันไหนก็ได้ สำคัญที่ซื้อสม่ำเสมอ" : `ช่วงที่ถูกสุดกับแพงสุดของเดือนต่างกัน ~${t.spreadPct.toFixed(1)}% ของทุน`}
        {market === "US" ? " · หุ้น US: วันตลาดสหรัฐ = คืนวันนั้นตามเวลาไทย" : ""}
      </p>
      <p className="dc-foot">% ติดลบ = ถูกกว่าค่าเฉลี่ย · ช่วงของเดือนเทียบกับ DCA วันทำการแรกของเดือน · แนวโน้มในอดีต ไม่รับประกันอนาคต</p>
    </section>
  );
}
