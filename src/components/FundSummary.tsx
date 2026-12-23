"use client";
import { useEffect, useState, type ReactNode } from "react";
import type { StockData } from "@/lib/types";
import AnalystCard from "./AnalystCard";
import CompanyCard from "./CompanyCard";
import DeepCards from "./DeepCards";

type Tone = "good" | "bad" | "mid";
interface Tag { id: string; text: string; tone: Tone; why: string }

const growth = (rows?: { value: number }[]) => {
  if (!rows || rows.length < 2) return null;
  const a = rows[rows.length - 2].value, b = rows[rows.length - 1].value;
  return a > 0 ? (b / a - 1) * 100 : null;
};

/** การ์ดพื้นฐานใบเดียว (หน้าตาเดียวกับการ์ดเทคนิค): คำตัดสิน → ตัวเลขหลัก → หัวข้อแตะดูรายละเอียด */
export default function FundSummary({ data }: { data: StockData }) {
  const [open, setOpen] = useState<string | null>(null);
  // แตะหัวข้อในคะแนนหุ้น → เปิดแถวที่เกี่ยวข้อง
  useEffect(() => {
    const on = (e: Event) => setOpen((e as CustomEvent<string>).detail);
    window.addEventListener("investpui:fundrow", on);
    return () => window.removeEventListener("investpui:fundrow", on);
  }, []);
  const fv = data.fairValue;
  const price = data.lastClose;
  const tags: Tag[] = [];

  const v = fv.analystView;
  if (fv.analystTarget != null && price > 0) {
    const up = (fv.analystTarget / price - 1) * 100;
    const buy = v ? v.strongBuy + v.buy : 0, all = v ? buy + v.hold + v.sell + v.strongSell : 0;
    const buyPct = all ? (buy / all) * 100 : null;
    tags.push({ id: "an", tone: up >= 15 ? "good" : up <= 0 ? "bad" : "mid",
      text: `เป้า ${up >= 0 ? "+" : ""}${up.toFixed(0)}%`,
      why: `นักวิเคราะห์ตั้งเป้าเฉลี่ย ${fv.analystTarget.toFixed(2)}${buyPct != null ? ` · ${buyPct.toFixed(0)}% แนะนำซื้อ` : ""}` });
  }

  const pe = data.deep?.pe;
  if (pe?.current != null) {
    const cheap = pe.current < pe.low, rich = pe.current > pe.high;
    tags.push({ id: "pe", tone: cheap ? "good" : rich ? "bad" : "mid",
      text: cheap ? "ถูกกว่าอดีต" : rich ? "แพงกว่าอดีต" : "ราคาปกติ",
      why: `P/E ตอนนี้ ${pe.current.toFixed(1)} · ช่วงปกติ ${pe.years} ปี ${pe.low.toFixed(1)}–${pe.high.toFixed(1)}` });
  }

  const eq = data.deep?.earnings ?? [];
  if (eq.length) {
    const beats = eq.filter(r => (r.surprisePercent ?? 0) > 0).length;
    tags.push({ id: "eps", tone: beats >= Math.ceil(eq.length * 0.75) ? "good" : beats <= eq.length / 2 ? "bad" : "mid",
      text: `งบดีกว่าคาด ${beats}/${eq.length}`, why: `กำไรต่อหุ้น ${eq.length} ไตรมาสล่าสุด ออกมาดีกว่าที่นักวิเคราะห์คาด ${beats} ครั้ง` });
  }

  const c = data.company;
  const rev = growth(c?.revenue), ni = growth(c?.netIncome);
  if (rev != null) tags.push({ id: "rev", tone: rev >= 10 ? "good" : rev < 0 ? "bad" : "mid",
    text: rev >= 0 ? `รายได้โต ${rev.toFixed(0)}%` : `รายได้หด ${Math.abs(rev).toFixed(0)}%`, why: "รายได้ปีล่าสุดเทียบปีก่อน" });
  if (ni != null) tags.push({ id: "ni", tone: ni >= 10 ? "good" : ni < 0 ? "bad" : "mid",
    text: ni >= 0 ? `กำไรโต ${ni.toFixed(0)}%` : `กำไรลด ${Math.abs(ni).toFixed(0)}%`, why: "กำไรสุทธิปีล่าสุดเทียบปีก่อน" });
  if (c?.cash != null && c?.debt != null) {
    const ok = c.cash >= c.debt;
    tags.push({ id: "debt", tone: ok ? "good" : c.debt > c.cash * 3 ? "bad" : "mid",
      text: ok ? "เงินสดมากกว่าหนี้" : "หนี้มากกว่าเงินสด", why: "เงินสดและเงินลงทุนระยะสั้น เทียบหนี้สินที่มีดอกเบี้ยทั้งหมด" });
  }

  const good = tags.filter(t => t.tone === "good").length, bad = tags.filter(t => t.tone === "bad").length;
  const verdict = !tags.length ? { t: "ข้อมูลพื้นฐานยังไม่ครบ", k: "mid" }
    : good >= tags.length * 0.6 && bad === 0 ? { t: "พื้นฐานแข็งแรง", k: "good" } : bad >= tags.length * 0.4 ? { t: "พื้นฐานน่าห่วง", k: "bad" } : { t: "พื้นฐานปานกลาง", k: "mid" };
  const tag = (id: string) => tags.find(t => t.id === id);
  const cur = data.market === "TH" ? "THB" : "USD";
  const n2 = (n: number | null | undefined, suf = "") => (n != null && Number.isFinite(n) ? n.toFixed(2) + suf : null);
  const peTxt = (n: number | null | undefined) => (n != null && n > 200 ? "สูงมาก" : n2(n, "x"));
  const tiles = [
    { label: "P/E ปีหน้า", v: peTxt(fv.forwardPE), note: "ราคา ÷ กำไรคาดการณ์ปีหน้า · ยิ่งต่ำยิ่งถูก" },
    { label: "P/E ล่าสุด", v: peTxt(fv.trailingPE), note: "ราคา ÷ กำไร 12 เดือนล่าสุด" },
    { label: "เงินสด/ราคา", v: n2(fv.fcfYieldPercent, "%"), note: "กระแสเงินสดอิสระ ÷ มูลค่าบริษัท · ยิ่งสูงยิ่งคุ้ม" },
    { label: "ปันผล", v: n2(fv.dividendYieldPercent, "%"), note: "อัตราเงินปันผลต่อปี" },
  ].filter(t => t.v != null).slice(0, 3);

  // แถวหัวข้อ: ไอคอน + ประโยคสั้น + บรรทัดรอง · แตะเปิดรายละเอียด (เรียงตามความสำคัญ)
  type Row = { id: string; icon: string; title: string; sub: string; tone: Tone; body: ReactNode };
  const rows: Row[] = [];
  const an = tag("an");
  if (an) rows.push({ id: "an", icon: "🎯", title: `เป้านักวิเคราะห์ ${an.text.replace("เป้า ", "")}`, sub: an.why.replace("นักวิเคราะห์ตั้งเป้าเฉลี่ย ", "เป้าเฉลี่ย "), tone: an.tone,
    body: <AnalystCard value={fv} price={price} currency={cur} /> });
  const pt = tag("pe");
  const ps = data.deep?.ps;
  if (pt || ps) rows.push({ id: "val", icon: "💰", title: pt ? pt.text : "ประเมินด้วยยอดขาย", sub: pt ? pt.why : `ราคา ${ps!.current?.toFixed(1) ?? "—"} เท่าของยอดขาย`, tone: pt?.tone ?? "mid",
    body: <DeepCards deep={data.deep} trailingEps={fv.trailingEps ?? null} part="value" /> });
  const eps = tag("eps");
  if (eps) rows.push({ id: "eps", icon: "🧾", title: eps.text, sub: "กำไรต่อหุ้นรายไตรมาส เทียบที่นักวิเคราะห์คาด", tone: eps.tone,
    body: <DeepCards deep={data.deep} trailingEps={fv.trailingEps ?? null} part="results" /> });
  const gt = tag("ni") ?? tag("rev");
  const rv = tag("ni") ? tag("rev") : null;
  if (gt || c) rows.push({ id: "fin", icon: "📈", title: gt ? gt.text : "งบรายปี", sub: [rv?.text, "รายได้ · กำไร · เงินสดรายปี"].filter(Boolean).join(" · "), tone: gt?.tone ?? "mid",
    body: c ? <CompanyCard company={c} /> : <p className="sx-why">{gt?.why}</p> });
  const debt = tag("debt");
  if (debt) rows.push({ id: "debt", icon: "🏦", title: debt.text, sub: "เงินสดเทียบหนี้ที่มีดอกเบี้ย", tone: debt.tone, body: <p className="sx-why">{debt.why}</p> });

  return (
    <section className="signal-summary sx fx-card">
      <div className="sx-hero">
        <div className="sx-hero-top">
          <span className={`fx-verdict tone-${verdict.k}`}>{verdict.t}</span>
          {tags.length > 0 && <span className="tr-tf">ดี {good} · ระวัง {bad} จาก {tags.length}</span>}
        </div>
      </div>
      {tiles.length > 0 && (
        <div className="fx-metrics">
          {tiles.map(t => <div className="fx-metric" key={t.label} title={t.note}><small>{t.label}</small><b>{t.v}</b></div>)}
        </div>
      )}
      {rows.length > 0 && (
        <div className="sx-facts">
          {rows.map(r => {
            const isOpen = open === r.id;
            return (
              <div key={r.id} className={`sx-fact tone-${r.tone}${isOpen ? " is-open" : ""}`}>
                <button type="button" className="sx-fact-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.id)}>
                  <span className="sx-fact-ico" aria-hidden="true">{r.icon}</span>
                  <span className="sx-fact-txt"><b>{r.title}</b><small>{r.sub}</small></span>
                  <span className="sx-fact-chev" aria-hidden="true" />
                </button>
                {isOpen && <div className="sx-fact-body fx-body">{r.body}</div>}
              </div>
            );
          })}
        </div>
      )}
      {data.deep === undefined && <p className="ss-short">กำลังโหลดข้อมูลเชิงลึก…</p>}
    </section>
  );
}
