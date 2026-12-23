import { NextRequest, NextResponse } from "next/server";
import { getStockData } from "@/lib/stock-service";
import { classifyAsset } from "@/lib/portfolio-plan";
import { supportZones } from "@/lib/buy-plan";
import { atrSeries } from "@/lib/indicators";
import { completedCandles } from "@/lib/screener";
import { stageNow } from "@/lib/stage";
import { buildSrLevels, nearestSrLevels, type SrLevel } from "@/lib/sr-levels";
import type { PivotLevels, PriceZone, SrMode } from "@/lib/types";

function pickLevel(level: SrLevel | null) {
  return level ? { price: level.price, label: level.label } : null;
}

// แนวรับ/แนวต้านที่ใกล้ราคาปัจจุบันที่สุด ทั้งโหมดถือยาว (swing) และเทรดสั้น (pivot)
function nearestLevels(pivot: PivotLevels, zones: PriceZone[], price: number) {
  const out: Record<SrMode, { support: ReturnType<typeof pickLevel>; resistance: ReturnType<typeof pickLevel> }> = {
    swing: { support: null, resistance: null },
    pivot: { support: null, resistance: null },
  };
  for (const mode of ["swing", "pivot"] as const) {
    const { nearestSupport, nearestResistance } = nearestSrLevels(
      buildSrLevels(pivot, zones, mode),
      price
    );
    out[mode] = { support: pickLevel(nearestSupport), resistance: pickLevel(nearestResistance) };
  }
  return out;
}

// ราคาสดมาจาก /api/quotes ทุก 30 วิ → ส่วนนี้ (มูลค่ายุติธรรม/แนวรับ/กลุ่ม) ให้ CDN เก็บไว้ 2 นาที
// และส่งของเดิมไปก่อนระหว่างโหลดใหม่ (สูงสุด 10 นาที) → เปิดหน้าซ้ำ/อุปกรณ์อื่นได้ทันที
const CDN_CACHE = "public, s-maxage=120, stale-while-revalidate=600";

// Compatibility endpoint for the imported ReBalance application.
export async function GET(request: NextRequest) {
  const symbol = request.nextUrl.searchParams.get("symbol")?.trim();
  if (!symbol || symbol.length > 40 || !/^[a-zA-Z0-9.^=/_-]+$/.test(symbol)) {
    return NextResponse.json({ error: "กรุณาระบุสัญลักษณ์หุ้นที่ถูกต้อง" }, { status: 400 });
  }

  try {
    // หน้าปรับพอร์ตใช้แค่ราคา มูลค่ายุติธรรม แนวรับ/ต้าน และกลุ่ม → ข้ามปฏิทิน/ข้อมูลบริษัท/ราคานอกเวลา (เร็วขึ้น)
    const data = await getStockData(symbol, symbol.toUpperCase().endsWith(".BK") ? "TH" : "US", { screening: true });
    return NextResponse.json({
      symbol: data.resolvedSymbol,
      price: data.lastClose,
      fairValue: data.fairValue,
      srLevels: nearestLevels(data.pivot, data.zones, data.lastClose),
      // แนวรับ/ต้านทุกระดับ → หน้าปรับพอร์ตเลือกเทียบราคาสดเอง (กติกาเดียวกับหน้าวิเคราะห์ · ไม่ค้างตามราคาเก่า)
      srAll: {
        swing: buildSrLevels(data.pivot, data.zones, "swing").filter(l => l.kind !== "pivot").map(l => ({ p: Math.round(l.price * 10000) / 10000, k: l.kind === "support" ? "s" : "r", l: l.label })),
        pivot: buildSrLevels(data.pivot, data.zones, "pivot").filter(l => l.kind !== "pivot").map(l => ({ p: Math.round(l.price * 10000) / 10000, k: l.kind === "support" ? "s" : "r", l: l.label })),
      },
      // จัดกลุ่มอัตโนมัติ (หน้าปรับพอร์ต)
      plan: classifyAsset(data),
      // แผนซื้อ 3 ไม้ในหน้าปรับพอร์ต: แนวรับทุกระดับ + ความผันผวนรายวัน
      // ใช้แท่งที่ปิดแล้วเหมือนหน้าหุ้น/Watchlist → ไม้ซื้อตรงกันทุกหน้า
      supports: supportZones(completedCandles(data)).map(z => Math.round(z.price * 10000) / 10000),
      stage: stageNow(completedCandles(data)),
      atr: (() => { const a = atrSeries(completedCandles(data)).at(-1); return a != null && Number.isFinite(a) ? Math.round(a * 10000) / 10000 : null; })(),
    }, { headers: { "Cache-Control": CDN_CACHE } });
  } catch {
    return NextResponse.json({ error: "โหลดราคาไม่สำเร็จ" }, { status: 502 });
  }
}
