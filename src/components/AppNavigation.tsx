"use client";
import Link from "next/link";
import type { CSSProperties } from "react";

const ICONS = {
  stocks: <path d="M3 17l5-5 4 3 7-8M15 7h4v4" />,
  rebalance: <><circle cx="12" cy="12" r="8" /><path d="M12 4v8l6 4" /></>,
  screener: <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />,
} as const;

const TABS = [
  { key: "stocks", href: "/", label: "วิเคราะห์หุ้น" },
  { key: "rebalance", href: "/rebalance", label: "ปรับพอร์ต" },
  { key: "screener", href: "/screener", label: "ข่าวเด่น" },
] as const;

/** มือถือ: แถบล่างลอย มีวงกลมนูนเลื่อนตามแท็บที่เลือก · คอม: แถบบน */
export default function AppNavigation({ active }: { active: "stocks" | "rebalance" | "screener" }) {
  const idx = TABS.findIndex(t => t.key === active);
  // จำแท็บเดิมไว้ที่ <html> (อยู่ข้ามหน้า) → แถบของหน้าใหม่เล่นแอนิเมชันเลื่อนจากตำแหน่งเดิม
  const remember = () => { document.documentElement.dataset.navFrom = String(idx); };
  return (
    <nav className="app-navigation" aria-label="เมนูหลัก" data-active={active} style={{ "--i": idx } as CSSProperties}>
      <span className="nav-ind" aria-hidden="true">
        <svg className="nav-bump" viewBox="0 0 96 28"><path d="M0 26H11.23A10 10 0 0 0 20.66 19.33A29 29 0 0 1 75.34 19.33A10 10 0 0 0 84.77 26H96V28H0z" /><path className="nav-bump-edge" d="M0 26.5H11.23A10 10 0 0 0 20.66 19.33A29 29 0 0 1 75.34 19.33A10 10 0 0 0 84.77 26.5H96" /></svg>
        <span className="nav-orb" />
      </span>
      {TABS.map(t => (
        <Link key={t.key} href={t.href} onClick={remember} aria-current={active === t.key ? "page" : undefined}>
          <svg className="nav-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[t.key]}</svg>
          <span className="nav-lbl">{t.label}</span>
        </Link>
      ))}
    </nav>
  );
}
