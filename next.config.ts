import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // รูปแพะ: เก็บในเครื่องถาวร (1 ปี) · เปลี่ยนรูปแล้วเพิ่มเลข ?v= ในลิงก์ → เครื่องโหลดรูปใหม่เอง
  async headers() {
    return [
      { source: "/mascot/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    ];
  },
};

export default nextConfig;
