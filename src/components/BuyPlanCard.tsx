"use client";
import { useMemo, useState } from "react";
import type { Candle } from "@/lib/types";
import { buildBuyPlan } from "@/lib/buy-plan";
import type { Stage } from "@/lib/stage";
import { holdsStock, readPortfolio, suggestBudget } from "@/lib/today-actions";
import { getPrices, priceKey } from "@/lib/live-prices";

const PRESETS = [250, 500, 1000, 2000];

/** ถือหุ้นนี้อยู่และต่ำกว่าเป้า → งบเท่าที่ขาด · ไม่งั้นใช้งบล่าสุดที่เคยตั้ง */
function startBudget(id: string, price: number): { budget: number | null; hint: string | null } {
  const pf = readPortfolio();
  const shared = getPrices();
  const s = pf ? suggestBudget(pf, id, sid => shared[priceKey(sid)]?.price ?? (sid === id ? price : null)) : null;
  if (s && s.amount > 0) return { budget: s.amount, hint: `💡 ขาดเป้า ${s.gapPct.toFixed(1)}% → งบที่ควรเติม` };
  let saved: number | null = null;
  try { const v = Number(localStorage.getItem("buyBudget")); if (v > 0) saved = v; } catch { /* ignore */ }
  return { budget: saved, hint: pf && holdsStock(pf, id) ? "✅ ถึงเป้าแล้ว" : null };
}

/** แผนซื้อ 3 ไม้: งบเท่าไหร่ → ซื้อกี่หุ้น ที่ราคาเท่าไหร่ · ถ้าหลุดจุดตัดขาดทุนเสียเท่าไหร่ */
export default function BuyPlanCard({ id, price, candles, stop, fmt, cur, stage }: {
  id: string; price: number; candles: Candle[]; stop: number | null; fmt: (n: number) => string; cur: string; stage?: Stage | null;
}) {
  const [budget, setBudget] = useState<number>(500);
  const [hint, setHint] = useState<string | null>(null);
  // เปลี่ยนหุ้น → ตั้งงบเริ่มต้นใหม่ (ปรับระหว่างเรนเดอร์ · การ์ดนี้แสดงเฉพาะฝั่งเบราว์เซอร์หลังโหลดข้อมูลแล้ว)
  const [forId, setForId] = useState<string | null>(null);
  if (forId !== id) {
    setForId(id);
    const start = startBudget(id, price);
    if (start.budget) setBudget(start.budget);
    setHint(start.hint);
  }
  const pick = (v: number) => { setBudget(v); setHint(null); try { localStorage.setItem("buyBudget", String(v)); } catch { /* ignore */ } };
  const plan = useMemo(() => buildBuyPlan(budget, price, candles), [budget, price, candles]);
  if (!plan) return null;
  const totalShares = plan.tranches.reduce((s, t) => s + t.shares, 0);
  const risk = stop != null && stop < plan.avgPrice ? totalShares * (plan.avgPrice - stop) : null;
  return (
    <section className="bp-card">
      <div className="bp-head">
        <span className="bp-title">แผนซื้อ 3 ไม้</span>
        <label className="bp-budget">งบ {cur}
          <input type="number" inputMode="decimal" min={0} value={budget || ""} onChange={e => pick(Number(e.target.value) || 0)} aria-label="งบซื้อ" />
        </label>
      </div>
      <div className="bp-presets">{PRESETS.map(v => <button key={v} type="button" className={budget === v ? "on" : ""} onClick={() => pick(v)}>{cur}{v.toLocaleString("en-US")}</button>)}</div>
      {hint && <p className="bp-hint">{hint}</p>}
      {stage === 4 && <p className="bp-stage4">⚠️ Stage 4 ขาลง · รอตั้งฐานก่อนค่อยเติม</p>}
      <ol className="bp-list">
        {plan.tranches.map(t => (
          <li key={t.n} className={t.now ? "now" : ""}>
            <span className="bp-n">ไม้ {t.n}</span>
            <span className="bp-what"><b>{t.now ? "ซื้อได้เลย" : `ตั้งซื้อที่ ${fmt(t.price)}`}</b><small>{t.why}</small></span>
            <span className="bp-qty"><b>{t.shares >= 10 ? t.shares.toFixed(1) : t.shares.toFixed(2)} หุ้น</b><small>{cur}{Math.round(t.amount).toLocaleString("en-US")}</small></span>
          </li>
        ))}
      </ol>
      <div className="bp-sum">
        <span>ราคาเฉลี่ย 3 ไม้ <b>{fmt(plan.avgPrice)}</b> <em>−{plan.belowNowPct.toFixed(1)}%</em></span>
        {risk != null && <span>หลุดจุดตัดขาดทุน {fmt(stop!)} เสีย <b className="down">{cur}{Math.round(risk).toLocaleString("en-US")}</b> ({(risk / plan.budget * 100).toFixed(0)}% ของงบ)</span>}
      </div>
      
    </section>
  );
}
