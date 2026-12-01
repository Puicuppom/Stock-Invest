"use client";
import type { BacktestResult } from "@/lib/backtest";

const sgn = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;

/** ถ้าทำตามสัญญาณแอปเมื่อ 6 เดือนก่อน วันนี้ได้เท่าไหร่ เทียบซื้อทุกวัน */
export default function BacktestCard({ r }: { r: BacktestResult }) {
  const app = r.app;
  const diff = app ? app.returnPct - r.every.returnPct : null;
  const verdict = diff == null ? { t: "ช่วงนี้ไม่มีสัญญาณซื้อเลย", k: "mid" }
    : diff >= 3 ? { t: "ทำตามแอป ได้ดีกว่า", k: "good" }
    : diff <= -3 ? { t: "ทำตามแอป แย่กว่าซื้อทุกวัน", k: "bad" }
    : { t: "พอ ๆ กับซื้อทุกวัน", k: "mid" };
  const max = Math.max(Math.abs(app?.returnPct ?? 0), Math.abs(r.every.returnPct), 1);
  const Bar = ({ label, v, sub, me }: { label: string; v: number; sub: string; me?: boolean }) => (
    <li className={me ? "bt-me" : ""}>
      <span className="bt-l"><b>{label}</b><small>{sub}</small></span>
      <span className="bt-track"><i className={v >= 0 ? "up" : "down"} style={{ width: `${Math.max(4, (Math.abs(v) / max) * 100)}%` }} /></span>
      <span className={`bt-v ${v >= 0 ? "up" : "down"}`}>{sgn(v)}</span>
    </li>
  );
  return (
    <section className="bt-card">
      <div className="bt-head">
        <span className="bt-title">ถ้าทำตามแอป · 6 เดือน</span>
        <span className={`bt-verdict tone-${verdict.k}`}>{verdict.t}</span>
      </div>
      <ul className="bt-bars">
        {app && <Bar me label="ซื้อตามสัญญาณ" v={app.returnPct} sub={`$100 × ${r.signalDays} วันที่ขึ้น "ซื้อ"`} />}
        <Bar label="ซื้อทุกวัน" v={r.every.returnPct} sub={`$100 × ${Math.round(r.every.invested / 100)} วัน ไม่ดูอะไร`} />
      </ul>
      {r.avoidPct != null && (
        <p className="bt-note">
          สัญญาณ “ขาย” ช่วงนี้: 20 วันต่อมาราคา{r.avoidPct >= 0 ? `ลงเฉลี่ย ${r.avoidPct.toFixed(1)}% · เตือนถูกจังหวะ` : `กลับขึ้นเฉลี่ย ${(-r.avoidPct).toFixed(1)}% · เตือนเร็วไป`}
        </p>
      )}
      <p className="bt-foot">จำลองจากราคาปิดย้อนหลัง ไม่รวมค่าธรรมเนียม/ปันผล · ผลในอดีตไม่รับประกันอนาคต</p>
    </section>
  );
}
