"use client";
import { useEffect, useState } from "react";
import { attachTokenToApi, supabaseBrowser } from "@/lib/supabase-browser";

type Win = Window & { __investpuiAuth?: { email: string; signOut: () => Promise<void> } };

/** ล็อกอินด้วยอีเมล/รหัสผ่าน บัญชีเดียวกับลงทุนแมน · ยังไม่ล็อกอิน = ปิดหน้าทั้งหมดไว้ */
export default function AuthGate({ url, anon }: { url: string; anon: string }) {
  const sb = supabaseBrowser(url, anon);
  // แนบโทเคนตั้งแต่ก่อนหน้าอื่นเริ่มโหลดข้อมูล
  if (sb) attachTokenToApi(async () => (await sb.auth.getSession()).data.session?.access_token ?? null);
  const [state, setState] = useState<"loading" | "in" | "out" | "denied">("loading");
  const [who, setWho] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!sb) return;
    let alive = true;
    const expose = (mail: string) => {
      (window as Win).__investpuiAuth = { email: mail, signOut: async () => { await sb.auth.signOut(); location.reload(); } };
    };
    sb.auth.getSession().then(async ({ data }) => {
      if (!alive) return;
      const s = data.session;
      if (!s) { setState("out"); return; }
      expose(s.user.email ?? "");
      setState("in");
      // โปรเจกต์ Supabase ใช้ร่วมกับแอปอื่น → บัญชีอื่นล็อกอินได้ แต่ไม่มีสิทธิ์ใช้ InvestPui
      try {
        const r = await fetch("/api/me", { cache: "no-store" });
        if (alive && r.status === 403) { setWho(s.user.email ?? ""); setState("denied"); }
      } catch { /* ออฟไลน์ → ใช้ต่อ */ }
    });
    const { data: sub } = sb.auth.onAuthStateChange((ev, s) => {
      if (!alive) return;
      if (ev === "SIGNED_OUT") setState("out");
      if (s) { setState("in"); expose(s.user.email ?? ""); }
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [sb]);

  useEffect(() => {
    if (state !== "out" && state !== "denied") return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [state]);

  if (!sb || (state !== "out" && state !== "denied")) return null;

  if (state === "denied") return (
    <div className="auth-gate" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <div className="auth-card">
        <h1 id="auth-title">InvestPui</h1>
        <p>บัญชี <b>{who}</b> ไม่มีสิทธิ์ใช้ InvestPui</p>
        <button type="button" onClick={async () => { await sb.auth.signOut(); location.reload(); }}>ออกจากระบบ แล้วใช้บัญชีอื่น</button>
      </div>
    </div>
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr("");
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) { setBusy(false); setErr(/invalid/i.test(error.message) ? "อีเมลหรือรหัสผ่านไม่ถูกต้อง" : "เข้าสู่ระบบไม่สำเร็จ ลองใหม่อีกครั้ง"); return; }
    location.reload();   // โหลดใหม่ทั้งหน้า → ทุกส่วน (รวมหน้าปรับพอร์ต) ใช้เซสชันใหม่
  };

  return (
    <div className="auth-gate" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <form className="auth-card" onSubmit={submit}>
        <h1 id="auth-title">InvestPui</h1>
        <p>เข้าสู่ระบบด้วยบัญชีเดียวกับลงทุนแมน</p>
        <label>อีเมล<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label>รหัสผ่าน<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
        {err && <p className="auth-err" role="alert">{err}</p>}
        <button type="submit" disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}</button>
        <small>เครื่องนี้จะจำไว้ ไม่ต้องล็อกอินใหม่ทุกครั้ง</small>
      </form>
    </div>
  );
}
