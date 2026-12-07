"use client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/* บัญชีผู้ใช้ (Supabase Auth โปรเจกต์เดียวกับลงทุนแมน)
 * เก็บเซสชันในคีย์มาตรฐานของ supabase-js → หน้าปรับพอร์ต (iframe โดเมนเดียวกัน) ใช้เซสชันเดียวกันอัตโนมัติ */
let client: SupabaseClient | null = null;
export function supabaseBrowser(url: string, anon: string): SupabaseClient | null {
  if (typeof window === "undefined" || !url || !anon) return null;
  if (!client) client = createClient(url, anon, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  return client;
}

/* แนบโทเคนให้คำขอ /api/ ของเว็บเอง (เส้นทางข้อมูลส่วนตัวตรวจสิทธิ์จากโทเคนนี้) */
let patched = false;
/** API ที่ตรวจสิทธิ์ (ข้อมูลส่วนตัว) — แนบโทเคนเฉพาะพวกนี้
 *  API ข้อมูลสาธารณะ (ราคา · วิเคราะห์ · ข่าวเด่น · NAV · โลโก้) ห้ามแนบ: คำขอที่มี Authorization ทำให้ CDN ของ Vercel ไม่ใช้แคช → ช้าทุกครั้ง
 *  ต้องตรงกับ route ที่เรียก guard() (tests/api-auth-routes.test.ts ตรวจให้) */
export const PRIVATE_API = /^\/api\/(cron|health|history|me|portfolio-summary|push|watchlist)(\/|$)/;

export function attachTokenToApi(getToken: () => Promise<string | null>) {
  if (patched || typeof window === "undefined") return;
  patched = true;
  const orig = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(u, location.href);
      if (url.origin === location.origin && PRIVATE_API.test(url.pathname)) {
        const token = await getToken();
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        if (token) {
          if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
          return orig(input, { ...init, headers });
        }
        // ยังไม่ล็อกอิน: เซิร์ฟเวอร์ตอบ 401 แน่นอน → ตอบเองเลย ไม่ยิงซ้ำทุก 30 วิ/1 นาทีให้เปลืองเน็ต
        if (!headers.has("Authorization")) return new Response(JSON.stringify({ error: "ต้องเข้าสู่ระบบก่อน" }), { status: 401, headers: { "Content-Type": "application/json" } });
      }
    } catch { /* ไม่แนบ */ }
    return orig(input, init);
  };
}
