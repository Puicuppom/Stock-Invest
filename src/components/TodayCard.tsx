"use client";
import { useEffect, useState } from "react";
import type { WatchlistSignals, WatchlistSrTags, WatchlistQuotes } from "@/hooks/useSrWatchlistTags";
import { useTodayView } from "@/hooks/useTodayView";
import type { TodayViewItem, TodayView } from "@/lib/today-view";
import { usMarketClock } from "@/lib/today-glance";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** การ์ดเดียวทุกเช้า: ซื้อเพิ่ม / ถือไว้ / ทยอยขาย / ทบทวน — แตะชื่อหุ้นเพื่อเปิดดู
 * ข้อมูลชุดเดียวกับการ์ดในหน้าปรับพอร์ต (ส่งผ่าน todayPlan:v1) */
export default function TodayCard({ signals, tags, quotes, watchIds, onOpen }: {
  signals: WatchlistSignals; tags: WatchlistSrTags; quotes: WatchlistQuotes; watchIds: string[]; onOpen: (id: string) => void;
}) {
  const plan = useTodayView({ signals, tags, quotes, watchIds });
  const [open, setOpen] = useState(false);
  useEffect(() => { try { setOpen(localStorage.getItem("todayOpen2") === "1"); } catch { /* ignore */ } }, []);
  if (!plan) return null;
  const toggle = () => { setOpen(o => { try { localStorage.setItem("todayOpen2", o ? "0" : "1"); } catch { /* ignore */ } return !o; }); };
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
    <section className={`td-card${acts ? " has-acts" : ""}`}>
      <button type="button" className="td-head" onClick={toggle} aria-expanded={open}>
        <span className="td-title">☀️ วันนี้ทำอะไรดี{acts > 0 && <i className="td-count" aria-label={`${acts} เรื่องน่าทำ`}>{acts}</i>}</span>
        <small>{quiet ? `✅ พอร์ตอยู่ในแผน · ไม่ต้องทำอะไร · ถือ ${plan.hold} ตัว` : `${acts ? `${acts} เรื่องน่าทำ` : "ไม่มีอะไรต้องทำ"} · ${plan.pfName}`}</small>
        {!quiet && <i className={`td-caret${open ? " up" : ""}`} aria-hidden="true" />}
      </button>
      {/* มีเรื่องน่าทำ: โชว์ปุ่มลัดเด่น ๆ แม้การ์ดหุบอยู่ */}
      {acts > 0 && !open && (
        <div className="td-quick">
          {plan.buy.map(it => <button key={`b${it.id}`} type="button" className="tq tq-buy" onClick={() => onOpen(it.id)}><b>ซื้อ</b>{it.symbol}{it.amount ? <em>~{money(it.amount)}</em> : null}</button>)}
          {plan.trim.map(it => <button key={`t${it.id}`} type="button" className="tq tq-trim" onClick={() => onOpen(it.id)}><b>ลด</b>{it.symbol}{it.amount ? <em>~{money(it.amount)}</em> : null}</button>)}
          {plan.review.map(it => <button key={`r${it.id}`} type="button" className="tq tq-review" onClick={() => onOpen(it.id)}><b>ทบทวน</b>{it.symbol}</button>)}
        </div>
      )}
      <Glance v={plan} onOpen={onOpen} />
      {open && !quiet && (
        <div className="td-body">
          {plan.buy.length > 0 && <><h4>🟢 ซื้อเพิ่ม</h4><ul>{plan.buy.map(it => <Row key={it.id} it={it} kind="buy" />)}</ul></>}
          {plan.trim.length > 0 && <><h4>🟠 ทยอยขาย</h4><ul>{plan.trim.map(it => <Row key={it.id} it={it} kind="trim" />)}</ul></>}
          {plan.review.length > 0 && <><h4>🔍 ทบทวน</h4><ul>{plan.review.map(it => <Row key={it.id} it={it} kind="review" />)}</ul></>}
          {plan.hold > 0 && <p className="td-hold">⏸️ ถือไว้เฉย ๆ {plan.hold} ตัว</p>}
          {plan.watch.length > 0 && <><h4>👀 น่าจับตา (ยังไม่มีในพอร์ต)</h4><ul>{plan.watch.map(it => <Row key={it.id} it={it} kind="watch" />)}</ul></>}
          
        </div>
      )}
    </section>
  );
}

const WD = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
/** "วันนี้" / "พรุ่งนี้" / "ศ." ตามวันที่ไทย */
export function relDay(iso: string, now = Date.now()): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date(now));
  const d = Math.round((Date.parse(iso) - Date.parse(today)) / 86400_000);
  if (d <= 0) return "วันนี้";
  if (d === 1) return "พรุ่งนี้";
  return WD[new Date(`${iso}T00:00:00Z`).getUTCDay()];
}

/** แถบภาพรวม 3 ช่อง: ตลาด US · ประกาศถัดไป · หุ้นในพอร์ตที่ขยับแรงสุด */
function Glance({ v, onOpen }: { v: TodayView; onOpen: (id: string) => void }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  if (now == null) return null;
  const mk = usMarketClock(now);
  const nx = v.glance?.next && v.glance.next.at > now - 3600_000 ? v.glance.next : null;
  const mv = v.glance?.movers?.[0] ?? null;
  return (
    <div className="td-glance">
      <div className={`tg-tile${mk.open ? " on" : ""}`}><small><i className="tg-dot" />{mk.label}</small><b>{mk.text}</b></div>
      {nx ? (
        <a className="tg-tile" href="/screener"><small>📅 {relDay(nx.day, now)}{nx.time ? ` ${nx.time}` : ""}</small><b>{nx.title}</b></a>
      ) : null}
      {mv ? (
        <button type="button" className="tg-tile" onClick={() => onOpen(mv.id)}><small>🔥</small><b>{mv.symbol} <span className={mv.pct >= 0 ? "up" : "down"}>{mv.pct >= 0 ? "+" : ""}{mv.pct.toFixed(1)}%</span></b></button>
      ) : null}
    </div>
  );
}
