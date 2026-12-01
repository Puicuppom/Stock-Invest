"use client";
import { useEffect, useMemo, useState } from "react";
import type { WatchlistSignals, WatchlistSrTags, WatchlistQuotes } from "@/hooks/useSrWatchlistTags";
import { buildTodayPlan, readPortfolio, type TodayItem } from "@/lib/today-actions";
import { getPrices, priceKey } from "@/lib/live-prices";
import { getCachedStock } from "@/hooks/useSrWatchlistTags";
import { buildBuyPlan } from "@/lib/buy-plan";
import { completedCandles } from "@/lib/screener";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** การ์ดเดียวทุกเช้า: ซื้อเพิ่ม / ถือไว้ / ทยอยขาย / ทบทวน — แตะชื่อหุ้นเพื่อเปิดดู */
export default function TodayCard({ signals, tags, quotes, watchIds, onOpen }: {
  signals: WatchlistSignals; tags: WatchlistSrTags; quotes: WatchlistQuotes; watchIds: string[]; onOpen: (id: string) => void;
}) {
  const [pf, setPf] = useState<ReturnType<typeof readPortfolio>>(null);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    setPf(readPortfolio());
    try { setOpen(localStorage.getItem("todayOpen") !== "0"); } catch { /* ignore */ }
    const onStore = (e: StorageEvent) => { if (!e.key || /myPortfolio|rbActivePortfolio/.test(e.key)) setPf(readPortfolio()); };
    window.addEventListener("storage", onStore);
    return () => window.removeEventListener("storage", onStore);
  }, []);
  const plan = useMemo(() => {
    if (!pf) return null;
    const shared = getPrices();
    const price = (id: string) => quotes[id]?.price ?? shared[priceKey(id)]?.price ?? signals[id]?.price ?? null;
    return buildTodayPlan(pf, price, signals, tags, watchIds);
  }, [pf, signals, tags, quotes, watchIds]);
  if (!plan) return null;
  const toggle = () => { setOpen(o => { try { localStorage.setItem("todayOpen", o ? "0" : "1"); } catch { /* ignore */ } return !o; }); };
  const acts = plan.buy.length + plan.trim.length + plan.review.length;
  // ซื้อเพิ่ม: บอกราคาตั้งซื้อ 3 ไม้ (แนวรับ) ด้วย ไม่ใช่แค่ยอดเงิน
  const tranchesOf = (it: TodayItem) => {
    const d = getCachedStock(it.id), p = quotes[it.id]?.price ?? d?.lastClose;
    if (!d || !p || !it.amount) return null;
    return buildBuyPlan(it.amount, p, completedCandles(d))?.tranches ?? null;
  };
  const Row = ({ it, kind }: { it: TodayItem; kind: "buy" | "trim" | "review" | "watch" }) => {
    const tr = kind === "buy" ? tranchesOf(it) : null;
    return (
      <li>
        <button type="button" className={`td-row td-${kind}`} onClick={() => onOpen(it.id)}>
          <b>{it.symbol}</b>
          <span>{it.why}</span>
          {it.amount != null && it.amount > 0 && <em>{kind === "trim" ? "ลด" : "เติม"} ~{money(it.amount)}</em>}
          {tr && <small className="td-tr">{tr.map(t => `ไม้${t.n} ${t.now ? "ซื้อเลย" : `≤${t.price.toFixed(2)}`} (${money(t.amount)})`).join(" · ")}</small>}
        </button>
      </li>
    );
  };
  return (
    <section className="td-card">
      <button type="button" className="td-head" onClick={toggle} aria-expanded={open}>
        <span className="td-title">☀️ วันนี้ทำอะไรดี</span>
        <small>{acts ? `${acts} เรื่องน่าทำ` : "ไม่มีอะไรต้องทำ"} · {plan.pfName}</small>
        <i className={`td-caret${open ? " up" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="td-body">
          {plan.buy.length > 0 && <><h4>🟢 ซื้อเพิ่ม</h4><ul>{plan.buy.map(it => <Row key={it.id} it={it} kind="buy" />)}</ul></>}
          {plan.trim.length > 0 && <><h4>🟠 ทยอยขาย</h4><ul>{plan.trim.map(it => <Row key={it.id} it={it} kind="trim" />)}</ul></>}
          {plan.review.length > 0 && <><h4>🔍 ทบทวน</h4><ul>{plan.review.map(it => <Row key={it.id} it={it} kind="review" />)}</ul></>}
          <p className="td-hold">⏸️ ถือไว้เฉย ๆ {plan.hold} ตัว{!acts ? " · พอร์ตอยู่ในแผน ไม่ต้องทำอะไร 👍" : ""}</p>
          {plan.watch.length > 0 && <><h4>👀 น่าจับตา (ยังไม่มีในพอร์ต)</h4><ul>{plan.watch.map(it => <Row key={it.id} it={it} kind="watch" />)}</ul></>}
          <p className="td-foot">คิดจากเป้าสัดส่วนในหน้าปรับพอร์ต + คะแนนหุ้น + แนวรับ/ต้าน · ใช้ช่วยตัดสินใจ ไม่ใช่คำแนะนำการลงทุน</p>
        </div>
      )}
    </section>
  );
}
