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
export function attachTokenToApi(getToken: () => Promise<string | null>) {
  if (patched || typeof window === "undefined") return;
  patched = true;
  const orig = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(u, location.href);
      if (url.origin === location.origin && url.pathname.startsWith("/api/")) {
        const token = await getToken();
        if (token) {
          const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
          if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
          return orig(input, { ...init, headers });
        }
      }
    } catch { /* ไม่แนบ */ }
    return orig(input, init);
  };
}
