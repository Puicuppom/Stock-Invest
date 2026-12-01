"use client";
import { useEffect, useState } from "react";
import { upcomingMacro, nyToMs, MACRO_LAST, type MacroKind } from "@/lib/macro-calendar";
import type { ChipSignal } from "@/hooks/useSrWatchlistTags";

const TZ = "Asia/Bangkok";
const WD = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const MO = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const bkkKey = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(ms));
/** "ศ. 4 ธ.ค." จากวันที่ YYYY-MM-DD */
const dayLabel = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MO[m - 1]}`; };
const fmtTime = (ms: number) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));

type Kind = MacroKind | "xd" | "earn";
interface Row { key: string; kind: Kind; at: number; day: string; time: string | null; title: string; note?: string; id?: string }
export interface MacroStock { id: string; symbol: string; dates: ChipSignal["dates"] }

/** วันที่ตามตลาด → เวลาเรียง (เปิดตลาดวันนั้น) */
const stockAt = (iso: string, market: "TH" | "US") => market === "US" ? nyToMs(iso, "09:30") : Date.parse(`${iso}T10:00:00+07:00`);

function rowsOf(now: number, stocks: MacroStock[], days: number): Row[] {
  const until = now + days * 86400_000;
  const rows: Row[] = upcomingMacro(now, days).map(e => ({ key: `${e.kind}-${e.at}`, kind: e.kind, at: e.at, day: bkkKey(e.at), time: fmtTime(e.at), title: e.title, note: e.note }));
  const today = bkkKey(now);
  for (const s of stocks) {
    const d = s.dates; if (!d) continue;
    const add = (kind: "xd" | "earn", iso: string | null, title: string, note?: string) => {
      if (!iso || iso < today) return;
      const at = stockAt(iso, d.market); if (at > until) return;
      rows.push({ key: `${kind}-${s.id}-${iso}`, kind, at, day: iso, time: null, title, note, id: s.id });
    };
    add("xd", d.xd, `${s.symbol} ขึ้น XD`, "ถือก่อนวันนี้ถึงได้ปันผล");
    add("earn", d.earnings, `${s.symbol} ประกาศงบ`, d.earnEst ? "วันโดยประมาณ" : undefined);
  }
  return rows.sort((a, b) => a.at - b.at);
}

function when(r: Row, now: number): { text: string; hot: boolean } {
  const d = Math.round((Date.parse(r.day) - Date.parse(bkkKey(now))) / 86400_000);
  if (d <= 0) return { text: r.time && r.at <= now ? "เพิ่งออก" : "วันนี้", hot: true };
  if (d === 1) return { text: "พรุ่งนี้", hot: true };
  return { text: `อีก ${d} วัน`, hot: false };
}

/** ปฏิทินประกาศ: เศรษฐกิจ US (FED/CPI/PCE/จ้างงาน) + วัน XD/งบของหุ้นใน Watchlist · เวลาไทย */
export default function MacroCard({ stocks, onOpen }: { stocks: MacroStock[]; onOpen: (id: string) => void }) {
  const [now, setNow] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 10 * 60_000); return () => clearInterval(t); }, []);
  if (now == null) return null;
  const list = rowsOf(now, stocks, 45);
  const shown = open ? list : list.slice(0, 3);
  const stale = MACRO_LAST - now < 60 * 86400_000;
  return (
    <section className="mc-card">
      <button type="button" className="mc-head" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className="mc-title">📅 ปฏิทินประกาศ</span>
        <small>{open ? "45 วันข้างหน้า · เวลาไทย" : `ข่าวเศรษฐกิจ US + XD/งบหุ้นของคุณ · ${list.length} รายการ`}</small>
        <i className={`td-caret${open ? " up" : ""}`} aria-hidden="true" />
      </button>
      {shown.length > 0 ? (
        <ul className="mc-list">
          {shown.map(r => {
            const w = when(r, now);
            const body = (
              <>
                <span className="mc-date"><b>{dayLabel(r.day)}</b><small>{r.time ?? (r.kind === "xd" ? "XD" : "งบ")}</small></span>
                <span className="mc-name">{r.title}{r.note && <small>{r.note}</small>}</span>
                <em className={w.hot ? "hot" : ""}>{w.text}</em>
              </>
            );
            return (
              <li key={r.key}>
                {r.id
                  ? <button type="button" className={`mc-row mc-${r.kind}`} onClick={() => onOpen(r.id!)}>{body}</button>
                  : <div className={`mc-row mc-${r.kind}`}>{body}</div>}
              </li>
            );
          })}
        </ul>
      ) : <p className="mc-empty">ไม่มีประกาศใน 45 วันนี้</p>}
      {open && stale && <p className="mc-empty">ตารางข่าวเศรษฐกิจมีถึงสิ้นปี 2027 · รออัปเดตปีใหม่</p>}
    </section>
  );
}
