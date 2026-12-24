import { describe, expect, it } from "vitest";
import { nearLevel, rowSignal, signalList } from "@/lib/row-signal";

describe("row signal", () => {
  const lv = [{ p: 110, k: "r" as const }, { p: 100, k: "s" as const }, { p: 90, k: "s" as const }];
  it("near support within tolerance", () => {
    expect(nearLevel(lv, 100.8, 1)).toEqual({ kind: "support", price: 100 });
    expect(nearLevel(lv, 105, 1)).toBeNull();
    expect(nearLevel(lv, 109.5, 1)).toEqual({ kind: "resistance", price: 110 });
  });
  it("priority: event > S/R > reversal > trend; event icon carries the day", () => {
    const rev = { kind: "confirmed", dir: "up" as const, verdict: "x" };
    const sig = { event: { kind: "earnings", tone: "warn", text: "งบอีก 3 วัน", days: 3 }, dipKind: "weak", rev };
    expect(signalList(sig, "support").map(x => x.key)).toEqual(["ev", "sup", "rev"]);
    expect(signalList(sig, "support")[0].icon).toMatch(/^cal:\d+$/);
    expect(signalList({ trend: "up", event: { kind: "xd", tone: "warn", text: "XD อีก 2 วัน", days: 2 } }, "resistance").map(x => x.icon)).toEqual([expect.stringMatching(/^xd:\d+$/), "RES", "▲"]);
    expect(rowSignal({ rev }, null)?.icon).toBe("↗");
    expect(signalList({ rev, trend: "sideway" }, null).map(x => x.key)).toEqual(["rev"]);
    expect(signalList({ dipKind: "good" }, null)).toEqual([]);
    expect(signalList({ event: { kind: "earnings", tone: "dim", text: "งบ 22 ม.ค.", days: 29 } }, null)).toEqual([]);
  });
});
