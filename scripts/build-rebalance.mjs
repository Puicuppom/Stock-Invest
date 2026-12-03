// รวมไฟล์ rebalance-src/*.js (เรียงตามเลขหน้าชื่อ) → public/rebalance-app/app.js (ย่อขนาด + source map)
// และย่อ public/rebalance-app/styles.css → styles.min.css (หน้าเว็บโหลดตัวย่อ · แก้ที่ styles.css)
// ผลลัพธ์ยังเป็นสคริปต์ไฟล์เดียวแบบเดิม (ไม่ใช่ module) → ชื่อฟังก์ชันระดับบนสุดคงเดิม ปุ่ม onclick="..." ใช้ได้
// node scripts/build-rebalance.mjs          → เขียนไฟล์
// node scripts/build-rebalance.mjs --check  → ตรวจว่าไฟล์ผลลัพธ์ตรงกับต้นฉบับ (ไม่เขียน)
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(root, "rebalance-src");
const appDir = join(root, "public/rebalance-app");
const files = readdirSync(srcDir).filter(f => /^\d{2}-.+\.js$/.test(f)).sort();
if (!files.length) { console.error("ไม่พบไฟล์ใน rebalance-src/"); process.exit(1); }

const banner = "/* ⚠️ ไฟล์นี้สร้างอัตโนมัติจาก rebalance-src/*.js — อย่าแก้ตรงนี้ (จะถูกเขียนทับ) · แก้ที่ rebalance-src/ แล้วรัน npm run build:rebalance */";
const joined = files.map(f => `//#region ${f}\n${readFileSync(join(srcDir, f), "utf8").replace(/\s+$/, "")}\n//#endregion ${f}\n`).join("\n");

// ย่อ JS: ไม่ระบุ format → ไม่เปลี่ยนชื่อตัวแปร/ฟังก์ชันระดับบนสุด (สคริปต์อื่นและ onclick เรียกชื่อเหล่านี้)
const js = await transform(joined, {
  loader: "js", minify: true, target: "es2020", charset: "utf8", legalComments: "none",
  sourcemap: "external", sourcefile: "rebalance-src.js", banner,
});
const appJs = `${js.code}//# sourceMappingURL=app.js.map\n`;
const appMap = js.map;
const css = await transform(readFileSync(join(appDir, "styles.css"), "utf8"), { loader: "css", minify: true, target: ["safari15", "chrome100"], charset: "utf8", legalComments: "none" });
const outs = [["app.js", appJs], ["app.js.map", appMap], ["styles.min.css", css.code]];

if (process.argv.includes("--check")) {
  const stale = outs.filter(([f, t]) => !existsSync(join(appDir, f)) || readFileSync(join(appDir, f), "utf8") !== t).map(([f]) => f);
  if (stale.length) { console.error(`ไฟล์ไม่ตรงกับต้นฉบับ: ${stale.join(", ")} — รัน npm run build:rebalance`); process.exit(1); }
  console.log(`หน้าปรับพอร์ต: ไฟล์ผลลัพธ์ตรงกับต้นฉบับ (${files.length} ไฟล์)`);
} else {
  for (const [f, t] of outs) writeFileSync(join(appDir, f), t);
  const kb = n => `${(Buffer.byteLength(n) / 1024).toFixed(0)} KB`;
  console.log(`รวม ${files.length} ไฟล์ → app.js ${kb(joined)} → ${kb(appJs)} · styles ${kb(readFileSync(join(appDir, "styles.css"), "utf8"))} → ${kb(css.code)}`);
}
