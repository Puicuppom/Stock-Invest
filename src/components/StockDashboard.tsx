import ExtIcon from "./ExtIcon";
import TickFlash from "@/components/TickFlash";
import StockLogo from "./StockLogo";
import type { ReversalTag } from "@/lib/reversal";
import type { TradePlan } from "@/lib/trade-plan";
import { assetKindLabel } from "@/lib/instrument";
import type { AssetKind, FairValueResult } from "@/lib/types";
import type { TrendResult } from "@/lib/trend";
import { eventBadges, type StockEvents } from "@/lib/events";
import type { ExtendedQuote } from "@/lib/yahoo-quote";

interface StockDashboardProps {
  /** แท็บภาพรวม: ซ่อนป้ายบนหัว (มีรายละเอียดด้านล่างแล้ว) */
  onOverview?: boolean;
  /** DR ไทย: หุ้นแม่ (แตะเพื่อเปิด) */
  dr?: import("@/lib/dr").DrInfo | null;
  onOpenUnderlying?: (symbol: string) => void;
  symbol: string;
  companyName: string | null;
  currentPrice: number;
  change: number;
  changePercent: number;
  market: "TH" | "US";
  assetKind: AssetKind;
  fairValue: FairValueResult;
  /** แสดงในการ์ดสรุปสัญญาณแล้ว */
  tradePlan?: TradePlan;
  nearSupport: boolean;
  nearResistance: boolean;
  loading: boolean;
  onRefresh: () => void;
  trend?: TrendResult | null;
  events?: StockEvents | null;
  extended?: ExtendedQuote | null;
  logoSymbol?: string;
  /** ป้ายลดราคา/กับดัก — ใช้ตรรกะเดียวกับหน้า Watchlist */
  rev?: ReversalTag | null;
  dip?: { kind: string; label: string | null; short: string | null; drawdown: number | null } | null;
}

const DIP_TAG: Record<string, { icon: string; text: string }> = { good: { icon: "🏷️", text: "ลดราคา" }, trap: { icon: "⚠️", text: "ระวังกับดัก" }, watch: { icon: "👀", text: "น่าจับตา" }, weak: { icon: "🩹", text: "ลงลึก พื้นฐานอ่อน" } };

/** เลื่อนไปยังส่วนที่เกี่ยวข้องในการ์ดสรุปสัญญาณ แล้วกะพริบไฮไลต์ */
function jumpTo(id: string) {
  // สลับไปแท็บภาพรวมก่อน (รายละเอียดสัญญาณอยู่ที่นั่น) แล้วค่อยเลื่อนไปหา
  window.dispatchEvent(new CustomEvent("investpui:tab", { detail: "overview" }));
  window.setTimeout(() => jumpNow(id), 60);
}
/** แนวรับ/ต้านอยู่ในแท็บกราฟ */
function jumpChart() {
  window.dispatchEvent(new CustomEvent("investpui:tab", { detail: "chart" }));
  window.setTimeout(() => jumpNow("ss-sr"), 120);
}
function jumpNow(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.remove("ss-flash");
  void el.offsetWidth;
  el.classList.add("ss-flash");
  window.setTimeout(() => el.classList.remove("ss-flash"), 1600);
}

function formatPrice(value: number): string {
  return value.toFixed(2);
}

function formatDividendDisplay(
  dividendRate: number | null,
  dividendYieldPercent: number | null,
  market: "TH" | "US"
): string {
  const prefix = market === "TH" ? "฿" : "$";
  if (dividendRate != null && dividendRate > 0 && dividendYieldPercent != null) {
    return `${prefix}${dividendRate.toFixed(2)} (${dividendYieldPercent.toFixed(2)}%)`;
  }
  if (dividendRate != null && dividendRate > 0) {
    return `${prefix}${dividendRate.toFixed(2)}`;
  }
  if (dividendYieldPercent != null) {
    return `${dividendYieldPercent.toFixed(2)}%`;
  }
  return "—";
}

function rangeMarker(
  price: number,
  low: number,
  high: number
): number | null {
  if (high <= low) return null;
  return Math.min(100, Math.max(0, ((price - low) / (high - low)) * 100));
}

export default function StockDashboard({
  symbol,
  companyName,
  currentPrice,
  change,
  changePercent,
  market,
  assetKind,
  fairValue,
  nearSupport,
  nearResistance,
  loading,
  onRefresh,
  trend,
  events,
  extended,
  logoSymbol,
  dip,
  rev,
  onOverview,
  dr,
  onOpenUnderlying,
}: StockDashboardProps) {
  const evBadges = eventBadges(events, market);
  const dipTag = dip && DIP_TAG[dip.kind];
  const changePositive = change >= 0;
  const { range52w, dividendYieldPercent, dividendRate } = fairValue;

  const isGoldSpot = assetKind === "gold-spot";
  const isGoldEtf = assetKind === "gold-etf";
  const isGold = isGoldSpot || isGoldEtf;
  const isEtf = assetKind === "etf" || isGoldEtf;
  const kindLabel = assetKindLabel(assetKind);

  const weekPos =
    range52w && rangeMarker(currentPrice, range52w.low, range52w.high);


  const hasDividendDisplay =
    (dividendYieldPercent != null && dividendYieldPercent > 0) ||
    (dividendRate != null && dividendRate > 0);


  return (
    <section className={`stock-dashboard${onOverview ? " on-overview" : ""}`}>
      <div className="dash-top">
        <div className="dash-quote">
          <h1 className="dash-symbol">{logoSymbol && <StockLogo symbol={logoSymbol} size={30} />}{symbol}</h1>
          {companyName && <p className="dash-company">{companyName}</p>}
          {dr && (
            dr.matched
              ? <button type="button" className="dr-badge" onClick={() => onOpenUnderlying?.(dr.underlying)} title="พื้นฐาน/เป้านักวิเคราะห์มาจากหุ้นแม่ แปลงเป็นราคา DR แล้ว">DR ของ {dr.underlying} ›</button>
              : <span className="dr-badge muted" title="ไม่พบหุ้นแม่ฝั่ง US · ซ่อนตัวเลขพื้นฐานที่อาจผิดหน่วย">DR · ใช้ข้อมูลราคาอย่างเดียว</span>
          )}
          <div className="dash-price-row">
            <span className="dash-price"><TickFlash value={currentPrice}>{formatPrice(currentPrice)}</TickFlash></span>
            <span className={changePositive ? "change-up" : "change-down"}>
              {changePositive ? "+" : ""}
              {change.toFixed(2)} ({changePercent.toFixed(2)}%)
            </span>
          </div>
          {extended && (
            <p className="dash-ext" title="ราคานอกเวลาทำการ คนซื้อขายน้อย ราคาเหวี่ยงง่าย · สัญญาณต่าง ๆ ยังใช้ราคาปิด">
              <ExtIcon session={extended.session} size={13} /> <b>{formatPrice(extended.price)}</b>{" "}
              <em className={extended.changePercent >= 0 ? "change-up" : "change-down"}>{extended.changePercent >= 0 ? "+" : ""}{extended.changePercent.toFixed(2)}%</em>
            </p>
          )}
          {/* สัญญาณเด่นใต้ราคา: ลำดับเดียวกับไอคอนในรายการ (lib/row-signal) → อันแรก = ไอคอนที่เห็นในรายการ · โชว์ 3 อัน */}
          {(() => {
            type Chip = { key: string; text: string; tone: "good" | "bad" | "mid" | "ev"; title: string; go: () => void };
            const toOverview = () => jumpTo("sec-signal"), toChart = () => jumpChart();
            const list: Chip[] = [];
            for (const b of evBadges) if (b.tone !== "dim") list.push({ key: b.kind, text: `${b.kind === "earnings" ? "📅" : "💰"} ${b.text}`, tone: "ev", title: b.title, go: () => jumpTo("sec-signal") });
            if (nearSupport) list.push({ key: "sup", text: "🛡️ ใกล้แนวรับ", tone: "good", title: "ราคาใกล้แนวรับ", go: toChart });
            if (nearResistance) list.push({ key: "res", text: "🧱 ใกล้แนวต้าน", tone: "bad", title: "ราคาใกล้แนวต้าน", go: toChart });
            if (dip && dipTag) list.push({ key: "dip", text: `${dipTag.icon} ${dip.short ?? dipTag.text}${dip.drawdown != null ? ` ${dip.drawdown.toFixed(0)}%` : ""}`, tone: dip.kind === "good" ? "good" : dip.kind === "trap" ? "bad" : "mid", title: dip.label ?? dipTag.text, go: toOverview });
            if (rev?.kind === "confirmed") list.push({ key: "rev", text: rev.dir === "up" ? "↗ กลับตัวขึ้น ✓" : "↘ กลับตัวลง ✓", tone: rev.dir === "up" ? "good" : "bad", title: rev.verdict, go: toOverview });
            if (rev && rev.kind !== "confirmed") list.push({ key: "rev", text: rev.dir === "up" ? "↗ เริ่มกลับตัวขึ้น" : "↘ เริ่มกลับตัวลง", tone: "mid", title: rev.verdict, go: toOverview });
            if (trend) list.push({ key: "trend", text: `${trend.kind === "up" ? "↗" : trend.kind === "down" ? "↘" : "↔"} ${trend.label}`, tone: trend.kind === "up" ? "good" : trend.kind === "down" ? "bad" : "mid", title: "แนวโน้ม", go: toOverview });
            for (const b of evBadges) if (b.tone === "dim") list.push({ key: b.kind, text: `${b.kind === "earnings" ? "📅" : "💰"} ${b.text}`, tone: "ev", title: b.title, go: () => jumpTo("sec-signal") });
            const shown = list.slice(0, 3);
            if (!shown.length && !kindLabel) return null;
            return (
              <div className="dash-sig">
                {kindLabel && <span className="sig-chip tone-ev">{kindLabel}</span>}
                {shown.map((c, i) => (
                  <button key={c.key} type="button" className={`sig-chip tone-${c.tone}${i === 0 ? " is-lead" : ""}`} onClick={c.go} title={c.title}>{c.text}</button>
                ))}
              </div>
            );
          })()}
        </div>

        <button
          type="button"
          className={`refresh-btn dash-refresh${loading ? " is-loading" : ""}`}
          onClick={onRefresh}
          disabled={loading}
          aria-label="รีเฟรช"
          aria-busy={loading}
          title="อัปเดตราคา"
        >
          <svg className="rf-ico refresh-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v5h-5" /></svg>
        </button>
      </div>

      {isGold ? (
        <div className="dash-metrics">
          <div className="dash-metric dash-metric-wide">
            <p className="dash-metric-label">
              {isGoldSpot ? "XAU/USD" : "ETF ทอง"}
            </p>
            <p className="dash-metric-value">{formatPrice(currentPrice)}</p>
            {range52w && (
              <p className="dash-metric-sub">
                52W {formatPrice(range52w.low)} – {formatPrice(range52w.high)}
              </p>
            )}
          </div>
          {range52w && weekPos != null && (
            <div className="dash-metric dash-metric-wide">
              <p className="dash-metric-label">52 สัปดาห์</p>
              <div className="dash-mini-range">
                <div className="fv-range-track">
                  <span
                    className="fv-range-marker"
                    style={{ left: `${weekPos}%` }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      ) : !isEtf ? (
        null
      ) : isEtf ? (
        <div className="dash-metrics">
          <div className="dash-metric dash-metric-wide">
            <p className="dash-metric-label">ETF</p>
            <p className="dash-metric-value">{formatPrice(currentPrice)}</p>
            {range52w && weekPos != null && (
              <div className="dash-mini-range">
                <div className="fv-range-labels dash-range-labels">
                  <span>{formatPrice(range52w.low)}</span>
                  <span>{formatPrice(range52w.high)}</span>
                </div>
                <div className="fv-range-track">
                  <span
                    className="fv-range-marker"
                    style={{ left: `${weekPos}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="dash-metrics-cols">

            <div className="dash-metric">
              <p className="dash-metric-label">อัตราปันผล</p>
              <p className="dash-metric-value">
                {hasDividendDisplay
                  ? formatDividendDisplay(
                      dividendRate,
                      dividendYieldPercent,
                      market
                    )
                  : "—"}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="dash-metrics">
          <div className="dash-metric dash-metric-wide">
            <p className="dash-metric-label">ข้อมูลพื้นฐาน</p>
            <p className="dash-metric-value">{formatPrice(currentPrice)}</p>
            {range52w && weekPos != null && (
              <div className="dash-mini-range">
                <div className="fv-range-labels dash-range-labels">
                  <span>{formatPrice(range52w.low)}</span>
                  <span>{formatPrice(range52w.high)}</span>
                </div>
                <div className="fv-range-track">
                  <span
                    className="fv-range-marker"
                    style={{ left: `${weekPos}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

    </section>
  );
}
