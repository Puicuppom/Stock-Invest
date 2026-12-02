// รวมไฟล์ rebalance-src/*.js (เรียงตามเลขหน้าชื่อ) → public/rebalance-app/app.js
// ไฟล์ผลลัพธ์เป็นสคริปต์ไฟล์เดียวเหมือนเดิม (เบราว์เซอร์โหลดครั้งเดียว · ฟังก์ชันเรียกข้ามไฟล์ได้เหมือนเดิม)
// node scripts/build-rebalance.mjs          → เขียนไฟล์
// node scripts/build-rebalance.mjs --check  → ตรวจว่าไฟล์ผลลัพธ์ตรงกับต้นฉบับ (ไม่เขียน)
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(root, "rebalance-src");
const out = join(root, "public/rebalance-app/app.js");
const files = readdirSync(srcDir).filter(f => /^\d{2}-.+\.js$/.test(f)).sort();
if (!files.length) { console.error("ไม่พบไฟล์ใน rebalance-src/"); process.exit(1); }

const banner = "/* ⚠️ ไฟล์นี้สร้างอัตโนมัติจาก rebalance-src/*.js — อย่าแก้ตรงนี้ (จะถูกเขียนทับ)\n" +
  " * แก้ที่ rebalance-src/ แล้วรัน npm run build:rebalance */\n";
const body = files.map(f => `//#region ${f}\n${readFileSync(join(srcDir, f), "utf8").replace(/\s+$/, "")}\n//#endregion ${f}\n`).join("\n");
const text = banner + body;

if (process.argv.includes("--check")) {
  const cur = existsSync(out) ? readFileSync(out, "utf8") : "";
  if (cur !== text) { console.error("public/rebalance-app/app.js ไม่ตรงกับ rebalance-src/ — รัน npm run build:rebalance"); process.exit(1); }
  console.log(`app.js ตรงกับต้นฉบับ (${files.length} ไฟล์)`);
} else {
  writeFileSync(out, text);
  console.log(`รวม ${files.length} ไฟล์ → public/rebalance-app/app.js (${(text.length / 1024).toFixed(0)} KB)`);
}
