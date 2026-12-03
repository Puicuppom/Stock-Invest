import { NextResponse } from "next/server";
import { guard } from "@/lib/api-auth";
import { runAlerts } from "@/lib/alerts";
import { takeSnapshot } from "@/lib/history";
import { healthTick } from "@/lib/health";
import { loadPushState, logNote, savePushState, sendToAll } from "@/lib/push";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** ตรวจแจ้งเตือน · เรียกจาก 3 ทาง (กันพลาด):
 *  1) Vercel Cron วันละ 2 รอบที่แน่นอน: 08:00 ไทย (?slot=am · พร้อมบันทึกยอดพอร์ตประจำวัน) และ 19:00 ไทย (?slot=pre)
 *  2) GitHub Actions ทุก 15 นาที (GitHub มักเลื่อน/ข้ามรอบ จึงไม่พึ่งอย่างเดียว)
 *  3) แอปเปิดอยู่ → เรียกทุก ~15 นาที
 *  ?dry=1 = ดูว่าจะเตือนอะไรโดยไม่ส่ง · เรื่องเดิมไม่ส่งซ้ำ (จำว่าส่งแล้ว) */
export async function GET(request: Request) {
  const deny = await guard(request);
  if (deny) return deny;
  const url = new URL(request.url);
  try {
    const dry = url.searchParams.get("dry") === "1";
    const result = await runAlerts({ dryRun: dry });
    let snapshot: unknown = undefined;
    if (!dry && url.searchParams.get("slot") === "am") {
      snapshot = await takeSnapshot().catch(e => ({ error: e instanceof Error ? e.message : "snapshot failed" }));
    }
    // เช็คแหล่งข้อมูลราวชั่วโมงละครั้ง · พัง/หายพัง → แจ้งเจ้าของ
    let health: unknown = undefined;
    if (!dry) {
      health = await healthTick().then(async h => {
        if (!h) return undefined;
        if (h.notify) {
          const st = await loadPushState();
          const note = { ...h.notify, url: "/", tag: "health" };
          await sendToAll(st, note).catch(() => 0);
          logNote(st, note, "health");
          await savePushState(st);
        }
        return { down: h.state.down, failing: Object.keys(h.state.fails) };
      }).catch(e => ({ error: e instanceof Error ? e.message : "health failed" }));
    }
    return NextResponse.json({ ...result, snapshot, health }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "alerts failed" }, { status: 502 });
  }
}
