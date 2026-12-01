"use client";
import type { BacktestResult, MethodResult } from "@/lib/backtest";

const sgn = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;

/** งบ $1,000 เมื่อ 6 เดือนก่อน: ซื้อทีเดียว vs ทยอยรายเดือน vs ตามแผนไม้ของแอป */
export default function BacktestCard({ r, fmt }: { r: BacktestResult; fmt: (n: number) => string }) {
  const rows: { key: string; label: string; sub: string; m: MethodResult; me?: boolean }[] = [
    { key: "app", me: true, label: "ตามแผนไม้ของแอป", m: r.app, sub: `ได้ ${r.app.fills} ไม้ · ใช้เงิน ${r.app.usedPct.toFixed(0)}%` },
    { key: "monthly", label: "ทยอยเดือนละครั้ง", m: r.monthly, sub: "6 ครั้ง" },
    { key: "lump", label: "ซื้อทีเดียว", m: r.lump, sub: "ทั้งก้อน" },
  ];
  const best = [...rows].sort((a, b) => b.m.returnPct - a.m.returnPct)[0];
  const max = Math.max(...rows.map(x => Math.abs(x.m.returnPct)), 1);
  return (
    <details className="bt-card fold">
      <summary className="fold-head">
        <span className="fold-title">🧪 ย้อนหลัง 6 เดือน</span>
        <span className={`fold-val tone-${best.key === "app" ? "good" : "mid"}`}>{best.key === "app" ? "แผนแอปชนะ" : `${best.key === "monthly" ? "รายเดือน" : "ซื้อทีเดียว"}ชนะ`}</span>
        <i className="fold-caret" aria-hidden="true" />
      </summary>
      <ul className="bt-bars">
        {rows.map(x => (
          <li key={x.key} className={x.me ? "bt-me" : ""}>
            <span className="bt-l"><b>{x.label}</b><small>{x.sub}{x.m.avgCost != null ? ` · ทุน ${fmt(x.m.avgCost)}` : ""}</small></span>
            <span className="bt-track"><i className={x.m.returnPct >= 0 ? "up" : "down"} style={{ width: `${Math.max(4, (Math.abs(x.m.returnPct) / max) * 100)}%` }} /></span>
            <span className={`bt-v ${x.m.returnPct >= 0 ? "up" : "down"}`}>{sgn(x.m.returnPct)}</span>
          </li>
        ))}
      </ul>
      <p className="dc-note">งบ $1,000 · ไม่รวมค่าธรรมเนียม · อดีตไม่รับประกันอนาคต</p>
    </details>
  );
}
