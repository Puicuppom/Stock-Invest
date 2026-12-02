-- ล็อกข้อมูล InvestPui ให้เฉพาะเจ้าของ (บัญชีเดียวกับลงทุนแมน)
-- รันใน Supabase → SQL Editor → New query → วางทั้งไฟล์ → Run
-- ⚠️ รันหลังตั้ง REBALANCE_SUPABASE_SERVICE_KEY ใน Vercel และ Redeploy แล้วเท่านั้น (ไม่งั้นยอดรวม/แจ้งเตือนจะอ่านข้อมูลไม่ได้)
-- ⚠️ แก้อีเมลบรรทัดล่างให้เป็นอีเมลที่ใช้ล็อกอินลงทุนแมน

do $$
declare
  owner_email text := 'YOUR_EMAIL@example.com';   -- ← แก้ตรงนี้
  owner_id uuid;
  p record;
begin
  select id into owner_id from auth.users where lower(email) = lower(owner_email);
  if owner_id is null then raise exception 'ไม่พบบัญชี %', owner_email; end if;

  -- portfolios: เพิ่มเจ้าของ · แถวเดิมทั้งหมดเป็นของบัญชีนี้ · แถวใหม่ = ผู้ที่ล็อกอินอยู่
  alter table public.portfolios add column if not exists owner uuid;
  alter table public.portfolios alter column owner set default auth.uid();
  update public.portfolios set owner = owner_id where owner is null;

  -- ลบนโยบายเดิมทั้งหมด (เดิมเปิดให้ anon อ่าน/เขียน)
  for p in select policyname, tablename from pg_policies where schemaname = 'public' and tablename in ('portfolios', 'watchlists') loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

alter table public.portfolios enable row level security;
alter table public.watchlists enable row level security;

-- portfolios: เจ้าของเท่านั้น (หน้าปรับพอร์ตอ่าน/เขียน/รับการเปลี่ยนแปลงแบบสด)
create policy "owner select" on public.portfolios for select to authenticated using (owner = auth.uid());
create policy "owner insert" on public.portfolios for insert to authenticated with check (owner = auth.uid());
create policy "owner update" on public.portfolios for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
create policy "owner delete" on public.portfolios for delete to authenticated using (owner = auth.uid());

-- watchlists: เบราว์เซอร์ไม่ได้แตะตรง ๆ (ผ่าน /api/watchlist ฝั่งเซิร์ฟเวอร์ที่ใช้ service key) → ไม่มีนโยบาย = anon/ผู้ใช้ทั่วไปเข้าไม่ได้

-- ปิดสิทธิ์ anon ระดับตาราง (กันพลาดถ้ามีนโยบายเปิดค้าง)
revoke all on public.portfolios from anon;
revoke all on public.watchlists from anon;

-- ตรวจผล: ควรเห็นนโยบาย owner ทั้ง 4 ของ portfolios และไม่มีของ watchlists
select tablename, policyname, roles, cmd from pg_policies where schemaname = 'public' and tablename in ('portfolios', 'watchlists') order by 1, 2;
