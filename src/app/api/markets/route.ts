import { NextResponse } from "next/server";
import { fetchMarkets } from "@/lib/markets";

export const dynamic = "force-dynamic";

/** GET /api/markets → แถบสินทรัพย์หลัก (ดัชนี ทอง BTC ฯลฯ) · CDN จำ 1 นาที */
export async function GET() {
  try {
    const items = await fetchMarkets();
    if (!items.length) throw new Error("ไม่ได้ข้อมูลตลาด");
    return NextResponse.json({ items, at: Date.now() }, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "markets failed" }, { status: 502 });
  }
}
