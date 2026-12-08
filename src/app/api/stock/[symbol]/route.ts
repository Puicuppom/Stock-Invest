import { NextRequest, NextResponse } from "next/server";
import { getStockData } from "@/lib/stock-service";
import { packCandles } from "@/lib/candle-pack";

/** จำนวนแท่งรายวันที่หน้าวิเคราะห์ต้องใช้ (ทดสอบใน tests/history-trim.test.ts ว่าผลการ์ดไม่เปลี่ยน) */
const FULL_BARS = 756;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ symbol: string }> }
) {
  const { symbol } = await params;
  const market = request.nextUrl.searchParams.get("market") as "TH" | "US" | null;

  try {
    const data = await getStockData(
      decodeURIComponent(symbol),
      market ?? "US",
      { screening: request.nextUrl.searchParams.get("mode") === "screen", deep: !request.nextUrl.searchParams.get("mode") }
    );
    // คัดหุ้นส่งราคาแค่ 1 ปี · Watchlist (lite) ~1.5 ปี พอสำหรับเส้น 200 วัน · ETF ส่งครบเพื่อดูประวัติการลงลึก/ฟื้นตัว
    // หน้าวิเคราะห์เต็ม: 3 ปี (756 วันทำการ) พอสำหรับทุกการ์ด (DCA ใช้ 3 ปี · ผลย้อนหลัง/แผนซื้อใช้ < 1.5 ปี)
    //   เดิมส่ง 10 ปี (~240 KB) · กราฟโหลดช่วงเวลาของตัวเองแยกจาก /chart อยู่แล้ว
    const mode = request.nextUrl.searchParams.get("mode");
    const keep = mode === "screen" ? 252 : mode === "lite" ? 400 : FULL_BARS;
    // ให้ CDN เก็บไว้: รายการ Watchlist/คัดหุ้น 2 นาที · หน้าวิเคราะห์เต็ม 1 นาที (ราคาสดมาจาก /api/quotes อยู่แล้ว)
    const cacheControl = mode ? "public, s-maxage=120, stale-while-revalidate=600" : "public, s-maxage=60, stale-while-revalidate=300";
    // ปัดทศนิยมราคา (Yahoo ส่งมา 15 หลัก) → ข้อมูลเล็กลงเกือบครึ่ง โหลดเร็วขึ้น ค่าไม่เปลี่ยน
    const r = (v: number) => (Number.isFinite(v) ? (Math.abs(v) >= 1 ? Math.round(v * 1e4) / 1e4 : Math.round(v * 1e6) / 1e6) : v);
    // ทองคำ (spot) ไม่ใช้ประวัติยาวในโหมด lite/screen (สัญญาณใช้ ≤ 1 ปี) · เดิมส่ง 10 ปี ~230 KB ทุกรอบ Watchlist
    const trim = data.assetKind === "stock" || (mode != null && data.assetKind === "gold-spot");
    const candles = (keep && trim ? data.candles.slice(-keep) : data.candles)
      .map(c => ({ ...c, open: r(c.open), high: r(c.high), low: r(c.low), close: r(c.close), volume: Math.round(c.volume) }));
    // ?pack=1 → แท่งราคาแบบคอลัมน์ (เล็กลง ~45%) · ไม่ส่ง pack = แบบเดิม (ไคลเอนต์เก่า/แอปอื่นยังใช้ได้)
    const cp = request.nextUrl.searchParams.get("pack") === "1" ? packCandles(candles) : null;
    if (cp) { const { candles: _drop, ...rest } = { ...data, candles }; void _drop; return NextResponse.json({ ...rest, cp }, { headers: { "Cache-Control": cacheControl } }); }
    return NextResponse.json({ ...data, candles }, { headers: { "Cache-Control": cacheControl } });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch stock data";
    return NextResponse.json({ error: message }, { status: 404 });
  }
}
