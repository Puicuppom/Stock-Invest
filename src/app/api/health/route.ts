import { guard } from "@/lib/api-auth";
import { CHECK_NAME, healthTick, loadHealth } from "@/lib/health";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/health → ผลเช็คแหล่งข้อมูลล่าสุด (แบนเนอร์เตือนในแอป) · ?run=1 = เช็คเดี๋ยวนี้ */
export async function GET(request: Request) {
  const deny = await guard(request);
  if (deny) return deny;
  const run = new URL(request.url).searchParams.get("run") === "1";
  const state = run ? (await healthTick(Date.now(), true))?.state ?? null : await loadHealth();
  const down = (state?.down ?? []).map(id => ({ id, name: CHECK_NAME[id], detail: state?.results.find(r => r.id === id)?.detail ?? null }));
  return Response.json({ at: state?.at ?? null, down, results: state?.results ?? [] }, { headers: { "Cache-Control": "no-store" } });
}
