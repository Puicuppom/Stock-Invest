/**
 * กองทุนรวมไทย: NAV ล่าสุด — ก.ล.ต. Open API (ตั้ง SEC_API_KEY) หรือ Finnomena (ไม่เป็นทางการ อาจถูกบล็อกจากเซิร์ฟเวอร์)
 */
const BASE = "https://www.finnomena.com/fn3/api/fund";
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "th-TH,th;q=0.9,en;q=0.8",
  Referer: "https://www.finnomena.com/fund",
};

export interface FundInfo { id: string; code: string; name: string }
export interface FundNav { code: string; name: string; nav: number; date: string; changePercent: number | null; source?: "sec" | "finnomena" }

let listMemo: { at: number; list: FundInfo[] } | null = null;

export async function fundList(): Promise<FundInfo[]> {
  if (listMemo && Date.now() - listMemo.at < 6 * 3600_000) return listMemo.list;
  // รายชื่อใหญ่ (~1MB) เกินแคชของ Next → เก็บในหน่วยความจำแทน
  const res = await fetch(`${BASE}/public/list`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`fund list failed (${res.status})`);
  const raw = (await res.json()) as { id?: string; short_code?: string; name_th?: string }[];
  const list = (Array.isArray(raw) ? raw : [])
    .filter(x => x.id && x.short_code)
    .map(x => ({ id: x.id!, code: x.short_code!.trim(), name: (x.name_th ?? "").trim() }));
  if (list.length) listMemo = { at: Date.now(), list };
  return list;
}

const norm = (s: string) => s.toUpperCase().replace(/\s+/g, "");

export async function findFund(code: string): Promise<FundInfo | null> {
  const key = norm(code);
  return (await fundList()).find(f => norm(f.code) === key) ?? null;
}

async function finnomenaSearch(q: string, limit = 8): Promise<FundInfo[]> {
  const key = norm(q);
  if (!key) return [];
  const list = await fundList();
  const starts = list.filter(f => norm(f.code).startsWith(key));
  const contains = list.filter(f => !norm(f.code).startsWith(key) && (norm(f.code).includes(key) || f.name.includes(q.trim())));
  return [...starts.sort((a, b) => a.code.length - b.code.length), ...contains].slice(0, limit);
}


/* ── ก.ล.ต. Open API v2 (ทางการ) — ใช้เมื่อตั้งค่า SEC_API_KEY ใน Vercel ── */
const SEC = "https://api.sec.or.th";
type SecProfile = { proj_id?: string; proj_abbr_name?: string; fund_class_name?: string; proj_name_th?: string; fund_status?: string; cancel_date?: string };
type SecNav = { proj_id?: string; fund_class_name?: string; nav_date?: string; last_val?: number };
const secKey = () => process.env.SEC_API_KEY?.trim() || "";

async function secPage<T>(path: string, revalidate: number): Promise<{ items: T[]; next: string }> {
  const res = await fetch(SEC + path, { headers: { "Ocp-Apim-Subscription-Key": secKey(), Accept: "application/json" }, next: { revalidate }, signal: AbortSignal.timeout(10000) });
  if (res.status === 204 || res.status === 404) return { items: [], next: "" };
  if (!res.ok) throw new Error(`SEC API ${res.status}`);
  const text = await res.text();
  if (!text.trim()) return { items: [], next: "" };
  const json = JSON.parse(text);
  return { items: Array.isArray(json?.items) ? json.items : Array.isArray(json) ? json : [], next: typeof json?.next_cursor === "string" ? json.next_cursor : "" };
}
async function secGet<T>(path: string, revalidate: number): Promise<T[]> {
  return (await secPage<T>(path, revalidate)).items;
}
/** อ่านครบทุกหน้า (ก.ล.ต. ให้หน้าละไม่เกิน 100 แถว ไม่เรียงวันที่ → วันล่าสุดอาจอยู่หน้าหลัง) · หน้าถัดไปพังก็ใช้เท่าที่ได้ */
async function secGetAll<T>(path: string, revalidate: number, maxPages = 6): Promise<T[]> {
  const first = await secPage<T>(path, revalidate);
  const out = [...first.items];
  let next = first.next;
  for (let i = 1; next && i < maxPages; i++) {
    try {
      const page = await secPage<T>(`${path}&cursor=${encodeURIComponent(next)}`, revalidate);
      out.push(...page.items);
      next = page.next;
    } catch { break; }
  }
  return out;
}

/** ดูข้อมูลดิบจาก ก.ล.ต. (ไว้ตรวจรูปแบบข้อมูล) — ไม่ส่งคีย์ออกไป */
export async function secRaw(path: string): Promise<{ status: number; body: string }> {
  if (!secKey() || !/^\/v2\/fund\//.test(path)) return { status: 400, body: "" };
  const res = await fetch(SEC + path, { headers: { "Ocp-Apim-Subscription-Key": secKey(), Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(10000) });
  return { status: res.status, body: (await res.text()).slice(0, 60000) };
}

// คลาสเดียว = "main" → ใช้ชื่อย่อโครงการ
const codeOf = (p: SecProfile) => {
  const cls = p.fund_class_name?.trim();
  return (cls && cls.toLowerCase() !== "main" ? cls : p.proj_abbr_name?.trim() || "").toUpperCase();
};
const active = (p: SecProfile) => !p.cancel_date && !/expired|cancel|liquidat|dissol/i.test(p.fund_status ?? "");

async function secProfiles(q: string): Promise<SecProfile[]> {
  return secGet<SecProfile>(`/v2/fund/general-info/profiles?project_info=${encodeURIComponent(q)}&page_size=50`, 86400);
}

/** หา proj_id ของรหัสกอง เช่น K-USA-A(A) → โครงการ K-USA (คลาสหาจาก NAV ภายหลัง) */
const secFindMemo = new Map<string, { projId: string; name: string } | null>();
async function secFind(code: string) {
  const key = norm(code);
  if (secFindMemo.has(key)) return secFindMemo.get(key)!;
  // ลองรหัสเต็มก่อน แล้วตัดส่วนท้าย (-A(A), (A), -H) ทีละขั้น เพื่อหาโครงการแม่
  const tries = [code, code.replace(/\([^)]*\)$/, ""), ...code.split("-").map((_, i, a) => a.slice(0, a.length - i).join("-")).slice(1)]
    .map(s => s.trim()).filter((s, i, a) => s.length >= 2 && a.indexOf(s) === i);
  for (const t of tries) {
    const rows = (await secProfiles(t)).filter(r => active(r) && r.proj_id);
    const hit = rows.find(r => norm(codeOf(r)) === key)
      ?? rows.find(r => norm(r.proj_abbr_name ?? "") === key)
      ?? rows.filter(r => key.startsWith(norm(r.proj_abbr_name ?? "")) && (r.proj_abbr_name ?? "").length >= 2)
        .sort((x, y) => (y.proj_abbr_name ?? "").length - (x.proj_abbr_name ?? "").length)[0];
    if (hit?.proj_id) {
      const found = { projId: hit.proj_id, name: hit.proj_name_th?.trim() || "" };
      secFindMemo.set(key, found);
      return found;
    }
  }
  secFindMemo.set(key, null);
  return null;
}

async function secNav(code: string): Promise<FundNav | null> {
  const f = await secFind(code);
  if (!f) return null;
  const key = norm(code);
  const day = (d: number) => new Date(Date.now() + 7 * 3600_000 - d * 86400_000).toISOString().slice(0, 10);
  const range = (from: number, to: number) => secGetAll<SecNav>(`/v2/fund/daily-info/nav?proj_id=${encodeURIComponent(f.projId)}&start_nav_date=${day(from)}&end_nav_date=${day(to)}&page_size=100`, 3600)
    .then(rows => rows.filter(r => Number(r.last_val) > 0 && r.nav_date));
  // ปกติ 12 วันล่าสุดพอ · แหล่งข้อมูลค้างนานกว่านั้น → ย้อนถึง 60 วัน (ยังมี NAV ล่าสุดที่รู้ ดีกว่าราคาหายทั้งกอง)
  const pick = (rows: SecNav[]) => {
    const classes = [...new Set(rows.map(r => norm(r.fund_class_name ?? "")))];
    // คลาสที่ตรงรหัส > คลาส main > มีคลาสเดียว
    return classes.includes(key) ? key : classes.includes("MAIN") ? "MAIN" : classes.length === 1 ? classes[0] : null;
  };
  let all = await range(12, 0);
  // ช่วงล่าสุดไม่มีคลาสนี้ หรือมีวันเดียว (คิด % เปลี่ยนไม่ได้) → ย้อนต่ออีก (ก.ล.ต. บางวันขาดบางคลาส)
  const want0 = pick(all);
  if (!want0 || all.filter(r => norm(r.fund_class_name ?? "") === want0).length < 2) all = all.concat(await range(60, 13));
  const want = pick(all);
  if (want == null) return null;
  const rows = all.filter(r => norm(r.fund_class_name ?? "") === want).sort((a, b) => String(b.nav_date).localeCompare(String(a.nav_date)));
  const [last, prev] = rows;
  if (!last) return null;
  const nav = Number(last.last_val);
  const prevNav = Number(prev?.last_val);
  return { code: code.toUpperCase(), name: f.name, nav, date: String(last.nav_date).slice(0, 10), changePercent: prevNav > 0 ? (nav / prevNav - 1) * 100 : null, source: "sec" };
}

async function secSearch(q: string, limit: number): Promise<FundInfo[]> {
  const rows = (await secProfiles(q.trim())).filter(active);
  const seen = new Set<string>();
  const out: FundInfo[] = [];
  for (const r of rows) {
    const code = codeOf(r);
    if (!code || seen.has(code) || !r.proj_id) continue;
    seen.add(code);
    out.push({ id: r.proj_id, code, name: r.proj_name_th?.trim() || "" });
  }
  const key = norm(q);
  return out.sort((a, b) => Number(norm(b.code).startsWith(key)) - Number(norm(a.code).startsWith(key)) || a.code.length - b.code.length).slice(0, limit);
}

/** แหล่งข้อมูล: ก.ล.ต. ถ้ามีคีย์ · ไม่งั้น Finnomena */
export function fundSource() { return secKey() ? "sec" : "finnomena"; }

/** NAV ห่างจากวันนี้ (เวลาไทย) กี่วัน */
export function navAgeDays(date: string, now = Date.now()): number {
  const today = new Date(now + 7 * 3600_000).toISOString().slice(0, 10);
  return Math.round((Date.parse(today) - Date.parse(date)) / 86400_000);
}

/** NAV ล่าสุด: ก.ล.ต. ก่อน · ถ้าข้อมูล ก.ล.ต. เก่ากว่า 1 วัน (ประกาศช้า/ระบบค้าง) ดู Finnomena ด้วยแล้วเลือกวันที่ใหม่กว่า
 *  (เคยเจอ ก.ล.ต. หยุดอัปเดตทั้งสัปดาห์ → NAV ค้าง ไม่ตรงแอปธนาคาร) */
export async function fundNav(code: string, only?: "sec" | "finnomena"): Promise<FundNav | null> {
  if (only === "sec") return secKey() ? secNav(code) : null;
  if (only === "finnomena" || !secKey()) return finnomenaNav(code);
  const sec = await secNav(code).catch(() => null);
  if (sec && navAgeDays(sec.date) <= 1) return sec;
  const fin = await finnomenaNav(code).catch(() => null);
  if (!sec || !sec.date) return fin;
  if (!fin || !fin.date || fin.date <= sec.date) return sec;
  return { ...fin, code: sec.code, name: sec.name || fin.name };
}

export async function searchFunds(q: string, limit = 8): Promise<FundInfo[]> {
  if (secKey()) return secSearch(q, limit);
  return finnomenaSearch(q, limit);
}

async function finnomenaNav(code: string): Promise<FundNav | null> {
  const f = await findFund(code);
  if (!f) return null;
  const res = await fetch(`${BASE}/v2/public/funds/${encodeURIComponent(f.id)}/latest`, { headers: HEADERS, next: { revalidate: 1800 }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const d = (await res.json())?.data;
  const nav = Number(d?.value);
  if (!Number.isFinite(nav) || nav <= 0) return null;
  const ch = Number(d?.d_change);
  return { code: f.code, name: f.name, nav, date: String(d?.date ?? "").slice(0, 10), changePercent: Number.isFinite(ch) ? ch : null, source: "finnomena" };
}
