import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  { ignores: [".next/**", "node_modules/**", "public/**", "rebalance-src/**", "next-env.d.ts"] },
  // กฎใหม่ของ React Compiler (มากับ Next 16): โค้ดเดิมตั้งใจใช้รูปแบบเหล่านี้ (โหลดค่าจากเครื่องใน effect · ref เก็บค่าล่าสุด)
  // ไม่ใช่บั๊ก → เตือนไว้ค่อย ๆ ปรับ แทนบังคับแก้ทีเดียว 35 จุด
  { rules: { "react-hooks/set-state-in-effect": "warn", "react-hooks/refs": "warn", "react-hooks/purity": "warn" } },
];

export default eslintConfig;
