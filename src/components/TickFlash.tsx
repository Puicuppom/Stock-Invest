"use client";
import { useState, type ReactNode } from "react";

/** กระพริบเขียว/แดงสั้น ๆ เมื่อราคาขยับ (ปรับ state ระหว่างเรนเดอร์ · key ใหม่ = เล่นแอนิเมชันใหม่) */
export default function TickFlash({ value, children, className = "" }: { value: number | null | undefined; children: ReactNode; className?: string }) {
  const [prev, setPrev] = useState(value);
  const [dir, setDir] = useState<"up" | "down" | null>(null);
  const [n, setN] = useState(0);
  if (value !== prev) {
    if (value != null && prev != null && value !== prev) { setDir(value > prev ? "up" : "down"); setN(k => k + 1); }
    setPrev(value);
  }
  return <span key={n} className={`tick ${dir && n ? `tick-${dir}` : ""} ${className}`.trim()}>{children}</span>;
}
