# ความปลอดภัย InvestPui

## หลักการ
- เข้าเว็บต้องล็อกอินด้วยบัญชี Supabase เดียวกับลงทุนแมน (`AuthGate`) · เซสชันจำไว้ในเครื่อง
- API ที่แตะข้อมูลส่วนตัวตรวจโทเคนล็อกอิน (`src/lib/api-auth.ts`): `portfolio-summary` `history` `watchlist` `push/*` (ยกเว้น `push/key`) `cron/*`
  - ตัวตั้งเวลาใช้ `Authorization: Bearer <CRON_SECRET>` แทน
- ข้อมูลพอร์ตในตาราง `portfolios` อ่าน/เขียนได้เฉพาะเจ้าของแถว (RLS `owner = auth.uid()`) · `watchlists` เข้าได้เฉพาะเซิร์ฟเวอร์ (service key)
- API ข้อมูลตลาด (ราคา · ข่าว · โลโก้ · กองทุน) เปิดสาธารณะ ไม่มีข้อมูลส่วนตัว

## ค่าที่ต้องตั้งใน Vercel (Settings → Environment Variables)
| ชื่อ | ค่า |
|---|---|
| `AUTH_ALLOWED_EMAILS` | อีเมลที่ใช้ล็อกอิน (หลายอันคั่นด้วย ,) · ตั้งแล้ว = เริ่มบังคับตรวจสิทธิ์ API |
| `REBALANCE_SUPABASE_SERVICE_KEY` | Supabase → Project Settings → API → `service_role` (ลับ · ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น) |
| `CRON_SECRET` | ข้อความสุ่มยาว ๆ (Vercel cron ส่งให้เองอัตโนมัติ) · ใส่ค่าเดียวกันใน GitHub → Settings → Secrets → Actions → `CRON_SECRET` |

## ลำดับเปิดใช้ (ห้ามสลับ)
1. Deploy โค้ด → ล็อกอินทุกเครื่องที่ใช้ (มือถือ คอม) · ลงทุนแมนล็อกอินอยู่แล้ว
2. ตั้งค่า 3 ตัวด้านบนใน Vercel → Redeploy
3. แก้อีเมลใน `supabase/lockdown.sql` แล้วรันใน Supabase SQL Editor
4. (แนะนำ) Supabase → Authentication → Sign In / Providers → ปิด "Allow new users to sign up"

ก่อนข้อ 3 ข้อมูลพอร์ตยังอ่านได้ด้วย anon key (ช่องโหว่เดิม) · ข้อ 3 คือขั้นที่ปิดจริง
