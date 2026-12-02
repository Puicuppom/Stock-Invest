import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // รูปแพะ/โลโก้แทบไม่เปลี่ยน → ให้มือถือเก็บไว้ 7 วัน (เปิดหน้าแล้วขึ้นทันที ไม่ต้องถามเซิร์ฟเวอร์ใหม่)
  async headers() {
    return [
      { source: "/mascot/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }] },
    ];
  },
};

export default nextConfig;
