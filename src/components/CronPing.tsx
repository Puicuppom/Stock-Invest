"use client";
import { useEffect } from "react";

/** แอปเปิดอยู่ → ช่วยเรียกตรวจแจ้งเตือนทุก ~15 นาที (ตัวตั้งเวลาของ GitHub มักข้ามรอบ)
 * เซิร์ฟเวอร์จำเรื่องที่ส่งแล้ว + กันรันซ้อน จึงไม่มีแจ้งเตือนซ้ำ */
const KEY = "cronPingAt", EVERY = 15 * 60 * 1000;
export default function CronPing() {
  useEffect(() => {
    const ping = () => {
      if (document.visibilityState !== "visible") return;
      let last = 0;
      try { last = Number(localStorage.getItem(KEY) || 0); localStorage.setItem(KEY, String(Date.now())); } catch { return; }
      if (Date.now() - last < EVERY) { try { localStorage.setItem(KEY, String(last)); } catch { /* ignore */ } return; }
      fetch("/api/cron/alerts", { cache: "no-store", keepalive: true }).catch(() => {});
    };
    const t0 = window.setTimeout(ping, 20_000);        // หลังหน้าโหลดเสร็จ ไม่แย่งเน็ตตอนเปิด
    const t = window.setInterval(ping, 60_000);
    return () => { window.clearTimeout(t0); window.clearInterval(t); };
  }, []);
  return null;
}
