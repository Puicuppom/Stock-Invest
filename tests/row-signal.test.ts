import { describe, expect, it } from "vitest";
import { nearLevel, rowSignal, signalList } from "@/lib/row-signal";

describe("row signal", () => {
  const lv = [{ p: 110, k: "r" as const }, { p: 100, k: "s" as const }, { p: 90, k: "s" as const }];
  it("near support within tolerance", () => {
    expect(nearLevel(lv, 100.8, 1)).toEqual({ kind: "support", price: 100 });
    expect(nearLevel(lv, 105, 1)).toBeNull();
    expect(nearLevel(lv, 109.5, 1)).toEqual({ kind: "resistance", price: 110 });
  });
  it("priority: event > S/R > dip > reversal", () => {
    const sig = { event: { kind: "earnings", tone: "warn", text: "งบอีก 3 วัน" }, dipKind: "weak", rev: { kind: "confirmed", dir: "up" as const, verdict: "x" } };
    expect(rowSignal(sig, "support")?.key).toBe("ev");
    expect(rowSignal({ ...sig, event: null }, "resistance")?.icon).toBe("🧱");
    expect(rowSignal({ ...sig, event: null }, null)?.icon).toBe("🩹");
    expect(rowSignal({ rev: sig.rev }, null)?.icon).toBe("↗");
    expect(signalList({ rev: sig.rev, trend: "sideway" }, null).map(x => x.key)).toEqual(["rev"]);
  });
});
