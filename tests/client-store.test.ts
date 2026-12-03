// @vitest-environment jsdom
/* ตัวช่วยค่าในเครื่อง: ฝั่งเซิร์ฟเวอร์ได้ค่าเริ่มต้น · ในเบราว์เซอร์อ่าน/เขียน/รับอัปเดตได้ */
import { describe, expect, it } from "vitest";
import { createElement, act } from "react";
import { renderToString } from "react-dom/server";
import { createRoot } from "react-dom/client";
import { useHydrated, useNow, useStoredValue, writeStored } from "@/hooks/useClientStore";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe({ k }: { k: string }) {
  const v = useStoredValue(k), h = useHydrated(), now = useNow(60_000);
  return createElement("i", null, `${v ?? "null"}|${h}|${now == null ? "none" : "time"}`);
}

describe("useClientStore", () => {
  it("ฝั่งเซิร์ฟเวอร์ = ค่าเริ่มต้น (ไม่อ่านเครื่อง → hydrate ไม่เพี้ยน)", () => {
    localStorage.setItem("t:a", "x");
    expect(renderToString(createElement(Probe, { k: "t:a" }))).toContain("null|false|none");
  });

  it("ในเบราว์เซอร์อ่านค่าจริง และอัปเดตทันทีเมื่อ writeStored", async () => {
    localStorage.setItem("t:b", "1");
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () => root.render(createElement(Probe, { k: "t:b" })));
    expect(el.textContent).toBe("1|true|time");
    await act(async () => writeStored("t:b", "2"));
    expect(el.textContent).toBe("2|true|time");
    expect(localStorage.getItem("t:b")).toBe("2");
    await act(async () => writeStored("t:b", null));
    expect(el.textContent).toBe("null|true|time");
    await act(async () => root.unmount());
  });

  it("ค่าที่ถูกเขียนตรง ๆ ระหว่างไม่มีใครฟัง → เปิดใหม่เห็นค่าล่าสุด", async () => {
    const el = document.createElement("div");
    let root = createRoot(el);
    await act(async () => root.render(createElement(Probe, { k: "t:c" })));
    expect(el.textContent?.startsWith("null|")).toBe(true);
    await act(async () => root.unmount());
    localStorage.setItem("t:c", "later");
    root = createRoot(el);
    await act(async () => root.render(createElement(Probe, { k: "t:c" })));
    expect(el.textContent?.startsWith("later|")).toBe(true);
    await act(async () => root.unmount());
  });
});
