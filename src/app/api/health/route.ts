import { guard } from "@/lib/api-auth";
import { CHECK_NAME, healthTick, loadHealth } from "@/lib/health";
import { readRow } from "@/lib/cloud-store";
import { yahooRaw } from "@/lib/yahoo-quote";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/health → ผลเช็คแหล่งข้อมูลล่าสุด (แบนเนอร์เตือนในแอป) · ?run=1 = เช็คเดี๋ยวนี้ */
export async function GET(request: Request) {
  const deny = await guard(request);
  if (deny) return deny;
  const sp = new URL(request.url).searchParams;
  // ?diag=db → วัดเวลาอ่านฐานข้อมูล 3 ครั้งติดกัน (ครั้งแรกรวมเปิดการเชื่อมต่อ) ไว้ดูว่าฐานข้อมูลอยู่ไกลแค่ไหน
  if (sp.get("diag") === "db") {
    const ms: number[] = [];
    for (let i = 0; i < 3; i++) { const t = Date.now(); await readRow("__diag__").catch(() => null); ms.push(Date.now() - t); }
    return Response.json({ region: process.env.VERCEL_REGION ?? null, ms }, { headers: { "Cache-Control": "no-store" } });
  }
  // ?diag=yahoo&s=NVDA → ข้อมูลดิบจาก Yahoo (ตรวจรอบซื้อขายใหม่/ฟิลด์ใหม่)
  if (sp.get("diag") === "yahoo") return Response.json(await yahooRaw((sp.get("s") ?? "NVDA").slice(0, 15), sp.get("fields")?.slice(0, 500)), { headers: { "Cache-Control": "no-store" } });
  const run = sp.get("run") === "1";
  const state = run ? (await healthTick(Date.now(), true))?.state ?? null : await loadHealth();
  const down = (state?.down ?? []).map(id => ({ id, name: CHECK_NAME[id], detail: state?.results.find(r => r.id === id)?.detail ?? null }));
  return Response.json({ at: state?.at ?? null, down, results: state?.results ?? [] }, { headers: { "Cache-Control": "no-store" } });
}
