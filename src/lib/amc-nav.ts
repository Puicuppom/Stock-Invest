/* NAV จากเว็บบริษัทจัดการกองทุน (บลจ.) โดยตรง — ใช้ตอนระบบเปิดข้อมูลของ ก.ล.ต. ประกาศช้า/ค้าง
 * ตอนนี้: Eastspring (หน้า "กองทุนรวม" สาธารณะ · robots.txt อนุญาต) หน้าเดียวมี NAV ทุกกองของ บลจ.
 * ดึงไม่เกินชั่วโมงละครั้งต่อเครื่องเซิร์ฟเวอร์ */
import type { FundNav } from "./fund";

const ES_URL = "https://www.eastspring.co.th/funds/mutual-funds";
const TTL = 60 * 60_000;
type Row = { nav: number; date: string; changePercent: number | null; name: string };
let esMemo: { at: number; rows: Promise<Map<string, Row>> } | null = null;

const norm = (s: string) => s.toUpperCase().replace(/\s+/g, "");
/** "/Date(1796313600000)/" → วันที่ (YYYY-MM-DD)
 *  เว็บส่งเที่ยงคืนตามเวลาเซิร์ฟเวอร์ (เจอ UTC+8: 16:00Z = 4 ธ.ค.) → ปัดด้วย +12 ชม. ได้วันที่ถูกไม่ว่าเซิร์ฟเวอร์อยู่โซน +0 ถึง +12 */
const navDay = (ms: number) => new Date(ms + 12 * 3600_000).toISOString().slice(0, 10);

/** อ่านข้อมูลกองทุนที่ฝังในหน้าเว็บ Eastspring (JSON ที่ถูกเข้ารหัส &quot;) → แผนที่ รหัสกอง → NAV */
export function parseEastspring(html: string): Map<string, Row> {
  const text = html.replace(/&quot;/g, '"');
  const out = new Map<string, Row>();
  const chunks = text.split('{"FundCode":"').slice(1);
  for (const c of chunks) {
    const code = c.slice(0, c.indexOf('"'));
    const navM = c.match(/"NAVPerUnit":"\s*([\d,]+(?:\.\d+)?)\s*"/);
    const dateM = c.match(/"NAVDate":"\\?\/Date\((\d+)\)\\?\/"/);
    if (!code || !navM || !dateM) continue;
    const nav = Number(navM[1].replace(/,/g, ""));
    if (!(nav > 0)) continue;
    const pctM = c.match(/"PercentChange":"\s*([+-])?\s*([\d.]+)%/);
    const nameM = c.match(/"FundName":"([^"]*)"/);
    const row: Row = { nav, date: navDay(Number(dateM[1])), changePercent: pctM ? (pctM[1] === "-" ? -1 : 1) * Number(pctM[2]) : null, name: nameM?.[1] ?? "" };
    const k = norm(code), prev = out.get(k);
    if (!prev || row.date > prev.date) out.set(k, row);   // รหัสเดียวกันซ้ำในหน้า → เอาวันล่าสุด
  }
  return out;
}

async function eastspringRows(): Promise<Map<string, Row>> {
  if (esMemo && Date.now() - esMemo.at < TTL) return esMemo.rows;
  const rows = (async () => {
    // หน้าใหญ่ (~2.4 MB) เกินแคชของ Next → จำในหน่วยความจำเอง
    const res = await fetch(ES_URL, { cache: "no-store", headers: { "User-Agent": "InvestPui/1.0 (personal portfolio; NAV once per hour)", Accept: "text/html" }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Eastspring ${res.status}`);
    const map = parseEastspring(await res.text());
    if (!map.size) throw new Error("Eastspring: อ่านข้อมูลกองทุนไม่ได้ (หน้าเว็บอาจเปลี่ยน)");
    return map;
  })();
  esMemo = { at: Date.now(), rows };
  rows.catch(() => { if (esMemo?.rows === rows) esMemo = null; });   // พลาด = ลองใหม่รอบหน้า ไม่จำความผิดพลาด
  return rows;
}

/** NAV จากเว็บ บลจ. · null = ไม่พบกองนี้ในเว็บ บลจ. ที่รองรับ
 *  (ไม่เดาจากรหัส: กองของ Eastspring บางกองไม่ขึ้นต้น ES- · หน้าเดียวมีทุกกอง ดึงชั่วโมงละครั้งอยู่แล้ว) */
export async function amcNav(code: string): Promise<FundNav | null> {
  const r = (await eastspringRows()).get(norm(code));
  return r ? { code: code.toUpperCase(), name: r.name, nav: r.nav, date: r.date, changePercent: r.changePercent, source: "eastspring" } : null;
}

/** ไว้เทสต์: ล้างความจำ */
export function _resetAmcMemo() { esMemo = null; }
