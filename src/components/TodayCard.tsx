"use client";
import { useEffect, useState } from "react";
import type { WatchlistSignals, WatchlistSrTags, WatchlistQuotes } from "@/hooks/useSrWatchlistTags";
import { useTodayView } from "@/hooks/useTodayView";
import type { TodayViewItem, TodayView } from "@/lib/today-view";
import { usMarketClock } from "@/lib/today-glance";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** การ์ดเดียวทุกเช้า: ซื้อเพิ่ม / ถือไว้ / ทยอยขาย / ทบทวน — แตะชื่อหุ้นเพื่อเปิดดู
 * ข้อมูลชุดเดียวกับการ์ดในหน้าปรับพอร์ต (ส่งผ่าน todayPlan:v1) */
type Kind = "buy" | "trim" | "review" | "watch";
const VERB: Record<Kind, string> = { buy: "ซื้อ", trim: "ลด", review: "ทบทวน", watch: "จับตา" };

/** การ์ดแจ้งเตือนบนสุด: ปุ่มเรื่องน่าทำ (แตะ = ขยายรายละเอียดเรื่องนั้น) + แถบภาพรวม
 * ข้อมูลชุดเดียวกับการ์ดในหน้าปรับพอร์ต (ส่งผ่าน todayPlan:v1) */
export default function TodayCard({ signals, tags, quotes, watchIds, onOpen }: {
  signals: WatchlistSignals; tags: WatchlistSrTags; quotes: WatchlistQuotes; watchIds: string[]; onOpen: (id: string) => void;
}) {
  const plan = useTodayView({ signals, tags, quotes, watchIds });
  const [sel, setSel] = useState<string | null>(null);
  if (!plan) return null;
  const acts = plan.buy.length + plan.trim.length + plan.review.length;
  const items: { it: TodayViewItem; kind: Kind }[] = [
    ...plan.buy.map(it => ({ it, kind: "buy" as Kind })), ...plan.trim.map(it => ({ it, kind: "trim" as Kind })),
    ...plan.review.map(it => ({ it, kind: "review" as Kind })), ...plan.watch.map(it => ({ it, kind: "watch" as Kind })),
  ];
  const keyOf = (kind: Kind, it: TodayViewItem) => `${kind}:${it.pf?.id ?? ""}:${it.id}`;
  const multi = new Set(items.map(x => x.it.pf?.id).filter(Boolean)).size > 1;
  const cur = items.find(x => keyOf(x.kind, x.it) === sel) ?? null;
  return (
    <section className={`td-card${acts ? " has-acts" : ""}`}>
      {(() => { const d = plan.glance?.dayPct; if (d == null) return null; const m = d >= 1 ? "up" : d <= -1 ? "down" : "flat";
        return <img className={`td-mascot m-${m}`} src={`/mascot/${m}.svg`} alt="" aria-hidden="true" width={84} height={72} />; })()}
      <div className="td-head">
        <span className="td-title">☀️ วันนี้ทำอะไรดี{acts > 0 && <i className="td-count" aria-label={`${acts} เรื่องน่าทำ`}>{acts}</i>}</span>
        <small>{acts ? `${acts} เรื่องน่าทำ · แตะเพื่อดูรายละเอียด` : `✅ พอร์ตอยู่ในแผน · ไม่ต้องทำอะไร · ถือ ${plan.hold} ตัว`}</small>
      </div>
      {items.length > 0 && (
        <div className="td-quick">
          {items.map(({ it, kind }) => {
            const key = keyOf(kind, it);
            return (
              <button key={key} type="button" className={`tq tq-${kind}${sel === key ? " on" : ""}`} aria-expanded={sel === key} onClick={() => setSel(sel === key ? null : key)}>
                <b>{VERB[kind]}</b>{it.symbol}{multi && it.pf ? <small className="tq-pf">{it.pf.name}</small> : null}{it.amount != null && it.amount > 0 && kind !== "watch" ? <em>~{money(it.amount)}</em> : null}
              </button>
            );
          })}
        </div>
      )}
      {cur && (
        <div className={`td-detail tq-${cur.kind}-d`}>
          <p><b>{cur.it.symbol}</b> · {cur.it.why}</p>
          {cur.it.pf && <p className="td-pf">พอร์ต {cur.it.pf.name}</p>}
          {cur.it.amount != null && cur.it.amount > 0 && cur.kind !== "watch" && <p>{cur.kind === "trim" ? "ลดลงราว" : "เติมราว"} <b>{money(cur.it.amount)}</b> ให้กลับเข้าเป้า</p>}
          {cur.kind === "buy" && cur.it.tranches?.length ? <p className="td-tr">{cur.it.tranches.map(t => `ไม้${t.n} ${t.now ? "ซื้อเลย" : `≤${t.price.toFixed(2)}`} (${money(t.amount)})`).join(" · ")}</p> : null}
          <button type="button" className="td-go" onClick={() => onOpen(cur.it.id)}>เปิด {cur.it.symbol} →</button>
        </div>
      )}
      <Glance v={plan} onOpen={onOpen} />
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
