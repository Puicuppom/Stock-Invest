import type { Metadata } from "next";
import AppNavigation from "@/components/AppNavigation";
import TodayPublisher from "@/components/TodayPublisher";

export const metadata: Metadata = {
  title: "ปรับพอร์ต | InvestPui.com",
  description: "จัดการพอร์ตและคำนวณการปรับสัดส่วนการลงทุน",
};

export default function RebalancePage() {
  return (
    <main className="rebalance-shell">
      <AppNavigation active="rebalance" />
      <TodayPublisher />
      {/* iframe จริงอยู่ที่ RebalanceHost (ค้างไว้ข้ามหน้า) · ช่องนี้บอกตำแหน่ง */}
      <div className="rebalance-frame rebalance-slot" aria-hidden="true" />
    </main>
  );
}
