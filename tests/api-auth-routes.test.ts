/* โทเคนต้องแนบครบทุก API ที่ตรวจสิทธิ์ และไม่แนบ API สาธารณะ (ไม่งั้น CDN ไม่แคช → ช้า) */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { PRIVATE_API } from "@/lib/supabase-browser";

const API = join(__dirname, "../src/app/api");
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : [p]; });

describe("PRIVATE_API", () => {
  for (const top of readdirSync(API)) {
    const guarded = files(join(API, top)).some(f => /\bguard\(|\bauthorize\(/.test(readFileSync(f, "utf8")));
    it(`/api/${top} ${guarded ? "ตรวจสิทธิ์ → แนบโทเคน" : "สาธารณะ → ไม่แนบ"}`, () => {
      expect(PRIVATE_API.test(`/api/${top}`)).toBe(guarded);
    });
  }
  it("หน้าปรับพอร์ตใช้รายการเดียวกัน", () => {
    const src = readFileSync(join(__dirname, "../rebalance-src/04-cloud.js"), "utf8");
    expect(src).toContain(PRIVATE_API.source.replace(/\\\//g, "\\/"));
  });
});
