import { SIG_SVG } from "@/lib/row-signal";

/** ไอคอนสัญญาณ: ลูกศร = SVG (อยู่กลางวงทุกเครื่อง) · อื่น ๆ = อีโมจิ */
export default function SigIcon({ icon }: { icon: string }) {
  const svg = SIG_SVG[icon];
  if (!svg) return <>{icon}</>;
  return (
    <svg className="sig-svg" viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"
      fill={svg.fill ? "currentColor" : "none"} stroke={svg.fill ? "none" : "currentColor"} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
      <path d={svg.d} />
    </svg>
  );
}
