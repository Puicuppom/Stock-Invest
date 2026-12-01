"use client";
import { useEffect, useMemo, useState } from "react";
import type { Candle } from "@/lib/types";
import { buildBuyPlan } from "@/lib/buy-plan";
import { holdsStock, readPortfolio, suggestBudget } from "@/lib/today-actions";
import { getPrices, priceKey } from "@/lib/live-prices";

const PRESETS = [250, 500, 1000, 2000];

/** แผนซื้อ 3 ไม้: งบเท่าไหร่ → ซื้อกี่หุ้น ที่ราคาเท่าไหร่ · ถ้าหลุดจุดตัดขาดทุนเสียเท่าไหร่ */
export default function BuyPlanCard({ id, price, candles, stop, fmt, cur }: {
  id: string; price: number; candles: Candle[]; stop: number | null; fmt: (n: number) => string; cur: string;
}) {
  const [budget, setBudget] = useState<number>(500);
  const [hint, setHint] = useState<string | null>(null);
  useEffect(() => {
    // ถือหุ้นนี้อยู่และต่ำกว่าเป้า → ตั้งงบให้เท่าที่ขาด · ไม่งั้นใช้งบล่าสุดที่เคยตั้ง
    const pf = readPortfolio();
    const shared = getPrices();
    const s = pf ? suggestBudget(pf, id, sid => shared[priceKey(sid)]?.price ?? (sid === id ? price : null)) : null;
    if (s && s.amount > 0) { setBudget(s.amount); setHint(`💡 ต่ำกว่าเป้าสัดส่วน ${s.gapPct.toFixed(1)}% → งบที่ควรเติม`); return; }
    setHint(pf && holdsStock(pf, id) ? "✅ ถึงเป้าสัดส่วนแล้ว · ใส่งบเองได้ถ้าอยากซื้อเพิ่ม" : null);
    try { const v = Number(localStorage.getItem("buyBudget")); if (v > 0) setBudget(v); } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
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
      <ol className="bp-list">
        {plan.tranches.map(t => (
          <li key={t.n} className={t.now ? "now" : ""}>
            <span className="bp-n">ไม้ {t.n}</span>
            <span className="bp-what"><b>{t.now ? "ซื้อได้เลย" : `ตั้งซื้อที่ ${fmt(t.price)}`}</b><small>{t.why} · {Math.round(t.amount / plan.budget * 100)}% ของงบ</small></span>
            <span className="bp-qty"><b>{t.shares >= 10 ? t.shares.toFixed(1) : t.shares.toFixed(2)} หุ้น</b><small>{cur}{Math.round(t.amount).toLocaleString("en-US")}</small></span>
          </li>
        ))}
      </ol>
      <div className="bp-sum">
        <span>ทุนเฉลี่ยถ้าได้ครบ <b>{fmt(plan.avgPrice)}</b> <em>ถูกกว่าตอนนี้ {plan.belowNowPct.toFixed(1)}%</em></span>
        {risk != null && <span>ถ้าหลุดจุดตัดขาดทุน {fmt(stop!)} เสียราว <b className="down">{cur}{Math.round(risk).toLocaleString("en-US")}</b> ({(risk / plan.budget * 100).toFixed(0)}% ของงบ)</span>}
      </div>
      <p className="bp-foot">ไม้ที่ไม่ได้ซื้อ (ราคาไม่ลงมาถึง) ถือเป็นเงินสดไว้ · ทบทวนแผนเดือนละครั้ง · เครื่องคิดเลขตามแนวรับ ไม่ใช่คำแนะนำการลงทุน</p>
    </section>
  );
}
