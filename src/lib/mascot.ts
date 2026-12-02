/** รูปแพะ: เก็บในเครื่องถาวร · เปลี่ยนรูปเมื่อไรให้เพิ่มเลขนี้ (และ MASCOT_V ใน public/rebalance-app/app.js) */
export const MASCOT_V = 3;
export const mascotSrc = (m: "up" | "down" | "flat") => `/mascot/${m}.webp?v=${MASCOT_V}`;
