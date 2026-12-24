import { SIG_SVG } from "@/lib/row-signal";

/** ไอคอนสัญญาณ: ลูกศร/แนวรับ-ต้าน = SVG (อยู่กลางวงทุกเครื่อง) · วันงบ/XD = ปฏิทินมีเลขวัน · อื่น ๆ = อีโมจิ */
export default function SigIcon({ icon }: { icon: string }) {
  const cal = /^(cal|xd):(\d*)$/.exec(icon);
  if (cal) {
    const xd = cal[1] === "xd";
    return (
      <svg className={`sig-svg sig-cal${xd ? " is-xd" : ""}`} viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true">
        <rect x="2.5" y="3.5" width="19" height="18" rx="3.5" className="cal-body" />
        <path d="M2.5 7A3.5 3.5 0 0 1 6 3.5h12A3.5 3.5 0 0 1 21.5 7v3h-19z" className="cal-head" />
        {xd && <text x="12" y="9.1" textAnchor="middle" className="cal-xd">XD</text>}
        <text x="12" y="19" textAnchor="middle" className="cal-day">{cal[2] || "•"}</text>
      </svg>
    );
  }
  const svg = SIG_SVG[icon];
  if (!svg) return <>{icon}</>;
  return (
    <svg className="sig-svg" viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"
      fill={svg.fill ? "currentColor" : "none"} stroke={svg.fill ? "none" : "currentColor"} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
      <path d={svg.d} />
    </svg>
  );
}
