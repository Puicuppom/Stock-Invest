"use client";
import type { BacktestResult, MethodResult } from "@/lib/backtest";

const sgn = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;

/** งบ $1,000 เมื่อ 6 เดือนก่อน: ซื้อทีเดียว vs ทยอยรายเดือน vs ตามแผนไม้ของแอป */
export default function BacktestCard({ r, fmt }: { r: BacktestResult; fmt: (n: number) => string }) {
  const rows: { key: string; label: string; sub: string; m: MethodResult; me?: boolean }[] = [
    { key: "app", me: true, label: "ตามแผนไม้ของแอป", m: r.app, sub: `ตั้งซื้อที่แนวรับ · ได้ซื้อ ${r.app.fills} ไม้ · ใช้เงิน ${r.app.usedPct.toFixed(0)}%` },
    { key: "monthly", label: "ทยอยเดือนละครั้ง", m: r.monthly, sub: "แบ่ง 6 ครั้งเท่า ๆ กัน" },
    { key: "lump", label: "ซื้อทีเดียววันแรก", m: r.lump, sub: "ลงทั้งก้อนเมื่อ 6 เดือนก่อน" },
  ];
  const best = [...rows].sort((a, b) => b.m.returnPct - a.m.returnPct)[0];
  const max = Math.max(...rows.map(x => Math.abs(x.m.returnPct)), 1);
  return (
    <section className="bt-card">
      <div className="bt-head">
        <span className="bt-title">ถ้าทำตามแอป · งบ $1,000 · 6 เดือน</span>
        <span className={`bt-verdict tone-${best.key === "app" ? "good" : "mid"}`}>{best.key === "app" ? "แผนของแอปดีที่สุด" : `${best.label} ดีที่สุด`}</span>
      </div>
      <ul className="bt-bars">
        {rows.map(x => (
          <li key={x.key} className={x.me ? "bt-me" : ""}>
            <span className="bt-l"><b>{x.label}</b><small>{x.sub}{x.m.avgCost != null ? ` · ทุนเฉลี่ย ${fmt(x.m.avgCost)}` : ""}</small></span>
            <span className="bt-track"><i className={x.m.returnPct >= 0 ? "up" : "down"} style={{ width: `${Math.max(4, (Math.abs(x.m.returnPct) / max) * 100)}%` }} /></span>
            <span className={`bt-v ${x.m.returnPct >= 0 ? "up" : "down"}`}>{sgn(x.m.returnPct)}</span>
          </li>
        ))}
      </ul>
      <p className="bt-foot">แผนไม้ = ตั้งซื้อ 3 ไม้ที่แนวรับ (40/30/30) ทบทวนทุกเดือน เงินที่ไม่ได้ใช้ถือเป็นเงินสด · ไม่รวมค่าธรรมเนียม/ปันผล · ผลในอดีตไม่รับประกันอนาคต</p>
    </section>
  );
}
