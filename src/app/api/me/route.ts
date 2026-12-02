import { authorize } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

/** GET /api/me → บัญชีที่ล็อกอินอยู่ใช้ InvestPui ได้ไหม (โปรเจกต์ Supabase ใช้ร่วมกับแอปอื่น · มีผู้ใช้คนอื่นด้วย) */
export async function GET(request: Request) {
  const a = await authorize(request);
  if (a.ok) return Response.json({ ok: true, email: a.email ?? null }, { headers: { "Cache-Control": "no-store" } });
  return Response.json({ ok: false, error: a.error }, { status: a.status, headers: { "Cache-Control": "no-store" } });
}
