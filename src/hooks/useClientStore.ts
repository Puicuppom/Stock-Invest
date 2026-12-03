"use client";
/* ค่าที่มีเฉพาะในเบราว์เซอร์ (localStorage · เวลาปัจจุบัน · หลัง hydrate) แบบที่ React แนะนำ
 * ใช้ useSyncExternalStore: ฝั่งเซิร์ฟเวอร์/ตอน hydrate ได้ค่าเริ่มต้น → หน้าไม่เพี้ยน
 * แล้วค่อยเปลี่ยนเป็นค่าจริงในเครื่อง โดยไม่ต้อง setState ใน useEffect */
import { useCallback, useSyncExternalStore } from "react";

/** subscribe ที่ไม่ฟังอะไร: ค่าอ่านครั้งเดียวหลัง hydrate (เช่น URL ตอนเปิดหน้า) */
export const noSubscribe = () => () => {};
const never = noSubscribe;

/** false ตอนเรนเดอร์ฝั่งเซิร์ฟเวอร์และตอน hydrate · true หลังจากนั้น */
export function useHydrated(): boolean {
  return useSyncExternalStore(never, () => true, () => false);
}

// ---------- localStorage ----------
const EV = "investpui:stored";
const cache = new Map<string, string | null>();
const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const snap = (key: string): string | null => {
  if (!cache.has(key)) cache.set(key, read(key));
  return cache.get(key) ?? null;
};

function subscribeKey(key: string, cb: () => void) {
  // ค่าอาจถูกเขียนตรง ๆ ที่อื่นระหว่างที่ไม่มีใครฟัง → อ่านใหม่ตอนเริ่มฟัง
  const fresh = read(key);
  if (fresh !== cache.get(key)) { cache.set(key, fresh); cb(); }
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== key) return;
    cache.set(key, read(key)); cb();
  };
  const onLocal = (e: Event) => { if ((e as CustomEvent<string>).detail === key) cb(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener(EV, onLocal);
  return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(EV, onLocal); };
}

/** อ่านค่าใน localStorage (null = ไม่มี / ฝั่งเซิร์ฟเวอร์) · อัปเดตเองเมื่อมีการ writeStored หรือแท็บอื่นเปลี่ยน */
export function useStoredValue(key: string): string | null {
  const sub = useCallback((cb: () => void) => subscribeKey(key, cb), [key]);
  return useSyncExternalStore(sub, () => snap(key), () => null);
}

/** เขียน localStorage แล้วแจ้งทุกคอมโพเนนต์ที่ใช้ useStoredValue(key) · value=null = ลบ */
export function writeStored(key: string, value: string | null) {
  try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* เต็ม / โหมดส่วนตัว */ }
  cache.set(key, value);
  window.dispatchEvent(new CustomEvent(EV, { detail: key }));
}

// ---------- เวลาปัจจุบัน ----------
const clocks = new Map<number, { now: number }>();
const clockOf = (ms: number) => {
  let c = clocks.get(ms);
  if (!c) { c = { now: Date.now() }; clocks.set(ms, c); }
  return c;
};

/** เวลาปัจจุบัน (ms) อัปเดตทุก `everyMs` · null ฝั่งเซิร์ฟเวอร์/ตอน hydrate */
export function useNow(everyMs: number): number | null {
  const sub = useCallback((cb: () => void) => {
    const c = clockOf(everyMs);
    const tick = () => { c.now = Date.now(); cb(); };
    if (Date.now() - c.now >= 1000) tick();   // เปิดหน้ามาทีหลัง → ไม่ใช้เวลาเก่าค้าง
    const t = window.setInterval(tick, everyMs);
    return () => window.clearInterval(t);
  }, [everyMs]);
  return useSyncExternalStore<number | null>(sub, () => clockOf(everyMs).now, () => null);
}
