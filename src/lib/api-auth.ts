/**
 * ตรวจสิทธิ์เรียก API ที่แตะข้อมูลส่วนตัว (พอร์ต · Watchlist · แจ้งเตือน · ประวัติ)
 *
 * ผ่านได้ 2 ทาง
 *  1. ตัวตั้งเวลา: Authorization: Bearer <CRON_SECRET>  (Vercel cron ส่งให้เองเมื่อตั้ง CRON_SECRET)
 *  2. ผู้ใช้ที่ล็อกอินด้วยบัญชี Supabase เดียวกับลงทุนแมน และอีเมลอยู่ใน AUTH_ALLOWED_EMAILS
 *
 * ยังไม่ตั้ง AUTH_ALLOWED_EMAILS = ยังไม่บังคับ (ช่วงเปลี่ยนผ่าน ให้ล็อกอินทุกเครื่องก่อนแล้วค่อยเปิด)
 */
const ALLOWED = (process.env.AUTH_ALLOWED_EMAILS ?? "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
export const authEnforced = () => ALLOWED.length > 0;

const tokenCache = new Map<string, { email: string; until: number }>();

async function emailOfToken(token: string): Promise<string | null> {
  const hit = tokenCache.get(token);
  if (hit && hit.until > Date.now()) return hit.email;
  const url = process.env.REBALANCE_SUPABASE_URL, anon = process.env.REBALANCE_SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  try {
    const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const u = await r.json() as { email?: string };
    const email = (u.email ?? "").toLowerCase();
    if (!email) return null;
    if (tokenCache.size > 200) tokenCache.clear();
    tokenCache.set(token, { email, until: Date.now() + 5 * 60_000 });
    return email;
  } catch { return null; }
}

export type AuthResult = { ok: true; via: "cron" | "user" | "open"; email?: string } | { ok: false; status: 401 | 403; error: string };

export async function authorize(request: Request): Promise<AuthResult> {
  const h = request.headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(.+)$/i.exec(h)?.[1]?.trim() ?? "";
  const cron = process.env.CRON_SECRET;
  if (cron && bearer && bearer === cron) return { ok: true, via: "cron" };
  if (!authEnforced()) return { ok: true, via: "open" };
  if (!bearer) return { ok: false, status: 401, error: "ต้องเข้าสู่ระบบก่อน" };
  const email = await emailOfToken(bearer);
  if (!email) return { ok: false, status: 401, error: "เซสชันหมดอายุ · เข้าสู่ระบบใหม่" };
  if (!ALLOWED.includes(email)) return { ok: false, status: 403, error: "บัญชีนี้ไม่มีสิทธิ์" };
  return { ok: true, via: "user", email };
}

/** ใช้ต้น route: const deny = await guard(request); if (deny) return deny; */
export async function guard(request: Request, headers: Record<string, string> = {}): Promise<Response | null> {
  const a = await authorize(request);
  if (a.ok) return null;
  return Response.json({ error: a.error }, { status: a.status, headers: { "Cache-Control": "no-store", ...headers } });
}
