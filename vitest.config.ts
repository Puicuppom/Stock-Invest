import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Vercel สร้างเว็บด้วย NODE_ENV=production → React โหมด production ไม่มี act() · เทสต์ต้องใช้โหมดพัฒนาเสมอ
  test: { include: ["tests/**/*.test.ts"], environment: "node", testTimeout: 20_000, env: { NODE_ENV: "test" } },
});
