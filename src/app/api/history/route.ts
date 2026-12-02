import { NextResponse } from "next/server";
import { guard } from "@/lib/api-auth";
import { loadHistoryWithBenchmarks } from "@/lib/history";

export const dynamic = "force-dynamic";
/** ประวัติยอดพอร์ตรายวัน (ให้หน้าปรับพอร์ตวาดกราฟเทียบดัชนี) */
export async function GET(request: Request) {
  const deny = await guard(request);
  if (deny) return deny;
  try {
    return NextResponse.json(await loadHistoryWithBenchmarks(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "history failed" }, { status: 502 });
  }
}
