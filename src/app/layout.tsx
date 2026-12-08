import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "../../public/design-system.css";
import "./globals.css";
import RegisterSW from "@/components/RegisterSW";
import Script from "next/script";
import SwipeNav from "@/components/SwipeNav";
import RebalanceHost from "@/components/RebalanceHost";
import MoodFx from "@/components/MoodFx";
import HotPrefetch from "@/components/HotPrefetch";
import AuthGate from "@/components/AuthGate";
import HealthBanner from "@/components/HealthBanner";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "InvestPui.com",
  description: "วิเคราะห์แนวรับแนวต้านหุ้น SET และ US",
  manifest: "/manifest.json",
  icons: { icon: "/icon.svg", apple: "/icon-180.png" },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "InvestPui",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // ซูมด้วยสองนิ้วได้ (อ่านตัวเลขเล็ก) · กันมือถือซูมเองตอนแตะช่องกรอก ด้วยตัวอักษร ≥16px ในช่องกรอก (globals.css)
  themeColor: "#15111f",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased ui2`}>
        {/* ค่าเหล่านี้เป็นค่าสาธารณะของ Supabase (anon key) · ข้อมูลถูกป้องกันด้วย RLS + การล็อกอิน */}
        <AuthGate url={process.env.REBALANCE_SUPABASE_URL ?? ""} anon={process.env.REBALANCE_SUPABASE_ANON_KEY ?? ""} />
        <HealthBanner />
        {children}
        <RebalanceHost />
        <MoodFx />
        {/* เดิมมี CronPing (แอปช่วยเรียกตรวจแจ้งเตือนทุก 15 นาที) · ตอนนี้ cron-job.org เรียกทุก 15 นาทีได้แน่นอนแล้ว จึงเอาออก ประหยัดเน็ตมือถือ */}
        <HotPrefetch />
        <RegisterSW />
        <SwipeNav />
        <Script src="/ptr.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
