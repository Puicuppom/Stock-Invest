import { NextRequest, NextResponse } from "next/server";
import { fundNav, fundSource, searchFunds, secRaw } from "@/lib/fund";

export const dynamic = "force-dynamic";

/**
 * GET /api/fund?q=K-USA        → ค้นหากองทุน (รหัส/ชื่อ)
 * GET /api/fund?codes=A,B      → NAV ล่าสุดของแต่ละกอง (บาท/หน่วย)
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  try {
    const raw = sp.get("raw");
    if (raw) return NextResponse.json(await secRaw(raw), { headers: { "Cache-Control": "no-store" } });
    const q = sp.get("q");
    if (q != null) return NextResponse.json({ funds: await searchFunds(q.slice(0, 40)) }, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
    const codes = [...new Set((sp.get("codes") ?? "").split(",").map(s => s.trim()).filter(Boolean))].slice(0, 40);
    const errors: string[] = [];
    const src = sp.get("src");
    const only = src === "sec" || src === "amc" ? src : undefined;   // ไว้เทียบแหล่งข้อมูล (ก.ล.ต. / เว็บ บลจ.)
    const rows = await Promise.all(codes.map(c => fundNav(c, only).catch(e => { errors.push(`${c}: ${e instanceof Error ? e.message : e}`); return null; })));
    const navs: Record<string, unknown> = {};
    codes.forEach((c, i) => { if (rows[i]) navs[c] = rows[i]; });
    // NAV ประกาศวันละครั้ง → ให้ CDN จำ 10 นาที (เปิดพอร์ตกองทุนซ้ำได้ทันที ไม่ต้องรอค้น ก.ล.ต. ใหม่) · มีข้อผิดพลาด = ไม่จำ
    const cache = errors.length ? "no-store" : "public, s-maxage=600, stale-while-revalidate=3600";
    return NextResponse.json({ navs, source: fundSource(), ...(errors.length ? { errors } : {}), at: Date.now() }, { headers: { "Cache-Control": cache } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "fund failed" }, { status: 502 });
  }
}
