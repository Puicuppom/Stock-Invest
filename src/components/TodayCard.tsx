"use client";
import { useEffect, useState } from "react";
import type { WatchlistSignals, WatchlistSrTags, WatchlistQuotes } from "@/hooks/useSrWatchlistTags";
import { useTodayView } from "@/hooks/useTodayView";
import type { TodayViewItem } from "@/lib/today-view";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** การ์ดเดียวทุกเช้า: ซื้อเพิ่ม / ถือไว้ / ทยอยขาย / ทบทวน — แตะชื่อหุ้นเพื่อเปิดดู
 * ข้อมูลชุดเดียวกับการ์ดในหน้าปรับพอร์ต (ส่งผ่าน todayPlan:v1) */
export default function TodayCard({ signals, tags, quotes, watchIds, onOpen }: {
  signals: WatchlistSignals; tags: WatchlistSrTags; quotes: WatchlistQuotes; watchIds: string[]; onOpen: (id: string) => void;
}) {
  const plan = useTodayView({ signals, tags, quotes, watchIds });
  const [open, setOpen] = useState(true);
  useEffect(() => { try { setOpen(localStorage.getItem("todayOpen") !== "0"); } catch { /* ignore */ } }, []);
  if (!plan) return null;
  const toggle = () => { setOpen(o => { try { localStorage.setItem("todayOpen", o ? "0" : "1"); } catch { /* ignore */ } return !o; }); };
  const acts = plan.buy.length + plan.trim.length + plan.review.length;
  const quiet = !acts && !plan.watch.length; // ไม่มีอะไรต้องทำ → เหลือบรรทัดเดียว
  const Row = ({ it, kind }: { it: TodayViewItem; kind: "buy" | "trim" | "review" | "watch" }) => {
    const tr = kind === "buy" ? it.tranches : null;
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
        <small>{quiet ? `✅ พอร์ตอยู่ในแผน · ถือ ${plan.hold} ตัว` : `${acts ? `${acts} เรื่องน่าทำ` : "ไม่มีอะไรต้องทำ"} · ${plan.pfName}`}</small>
        {!quiet && <i className={`td-caret${open ? " up" : ""}`} aria-hidden="true" />}
      </button>
      {open && !quiet && (
        <div className="td-body">
          {plan.buy.length > 0 && <><h4>🟢 ซื้อเพิ่ม</h4><ul>{plan.buy.map(it => <Row key={it.id} it={it} kind="buy" />)}</ul></>}
          {plan.trim.length > 0 && <><h4>🟠 ทยอยขาย</h4><ul>{plan.trim.map(it => <Row key={it.id} it={it} kind="trim" />)}</ul></>}
          {plan.review.length > 0 && <><h4>🔍 ทบทวน</h4><ul>{plan.review.map(it => <Row key={it.id} it={it} kind="review" />)}</ul></>}
          <p className="td-hold">⏸️ ถือไว้เฉย ๆ {plan.hold} ตัว</p>
          {plan.watch.length > 0 && <><h4>👀 น่าจับตา (ยังไม่มีในพอร์ต)</h4><ul>{plan.watch.map(it => <Row key={it.id} it={it} kind="watch" />)}</ul></>}
          
        </div>
      )}
    </section>
  );
}
