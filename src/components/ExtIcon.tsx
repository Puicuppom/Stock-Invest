/** ไอคอนราคานอกเวลา (ไม่มีสี ใช้สีตัวอักษร): ก่อนเปิด = พระอาทิตย์ขึ้น · หลังปิด = พระจันทร์ */
export default function ExtIcon({ session, size = 12 }: { session: "pre" | "post" | string; size?: number }) {
  const pre = session === "pre";
  return (
    <svg className="ext-ico" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={pre ? "ก่อนเปิด" : "หลังปิด"}>
      <title>{pre ? "ก่อนตลาดเปิด" : "หลังตลาดปิด"}</title>
      {pre
        ? <><path d="M17 18a5 5 0 0 0-10 0" /><path d="M12 2v5M4.2 10.2l1.4 1.4M1 18h2M21 18h2M18.4 11.6l1.4-1.4M23 22H1M8 6l4-4 4 4" /></>
        : <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" />}
    </svg>
  );
}
