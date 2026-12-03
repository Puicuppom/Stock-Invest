import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  { ignores: [".next/**", "node_modules/**", "public/**", "rebalance-src/**", "next-env.d.ts"] },
  // กฎของ React Compiler บังคับเป็น error แล้ว (ปรับโค้ดครบ 3 ธ.ค. 2026) · ค่าในเครื่องใช้ src/hooks/useClientStore.ts
  // ไม่ให้มีคำเตือนค้าง: npm run lint ใช้ --max-warnings 0
  { rules: { "react-hooks/set-state-in-effect": "error", "react-hooks/refs": "error", "react-hooks/purity": "error" } },
];

export default eslintConfig;
