/* หน้าปรับพอร์ต (JavaScript ธรรมดา): โหลดหน้าจริงใน jsdom แล้วเรียกสูตรคำนวณโดยตรง */
import { readFileSync } from "node:fs";
import { describe, expect, it, beforeAll } from "vitest";
import { JSDOM } from "jsdom";
import { trancheLevels as libTranche } from "@/lib/buy-plan";

type W = Window & Record<string, any>;  // eslint-disable-line @typescript-eslint/no-explicit-any
let w: W;
beforeAll(async () => {
  const html = readFileSync("public/rebalance-app/index.html", "utf8").replace(/<script[\s\S]*?<\/script>/g, "");
  const dom = new JSDOM(html, { url: "https://app.test/rebalance-app/index.html", runScripts: "dangerously", pretendToBeVisual: true });
  w = dom.window as unknown as W;
  w.localStorage.setItem("fxMid:v1", "35");
  w.localStorage.setItem("myPortfolio", JSON.stringify([
    { name: "MSFT", kind: "stock", group: "growth", shares: 10, avgCost: 300, target: 60 },
    { name: "K-USA-A(A)", kind: "fund", group: "growth", shares: 1000, avgCost: 15, target: 20 },
    { name: "PTT.BK", kind: "stock", group: "growth", shares: 100, avgCost: 30, target: 10 },
    { name: "USD", kind: "cash", group: "cash", shares: 1000, avgCost: 1, target: 5 },
    { name: "THB", kind: "cash", group: "cash", shares: 3500, avgCost: 1, target: 5 },
  ]));
  w.localStorage.setItem("priceCache:v1", JSON.stringify({
    MSFT: { price: 400, at: Date.now(), analysisAt: Date.now() },
    "K-USA-A(A)": { price: 20, at: Date.now(), navDate: "2026-12-01" },
    "PTT.BK": { price: 35, at: Date.now() },
  }));
  // ไม่ต่อเน็ต: ทุกคำขอล้มเหลวทันที (แอปต้องไม่พัง)
  w.fetch = (() => Promise.reject(new Error("offline"))) as typeof fetch;
  w.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof matchMedia;
  // API ของเบราว์เซอร์ที่ jsdom ไม่มี
  w.eval(`window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
    window.requestIdleCallback = cb => setTimeout(cb, 0);
    window.scrollTo = () => {}; HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (t, k) => k in t ? t[k] : () => ({ addColorStop() {} }), set: (t, k, v) => (t[k] = v, true) });
    window.BroadcastChannel = class { postMessage() {} close() {} addEventListener() {} };`);
  // รันแบบ <script> จริง (ตัวแปร let/const ระดับบนสุดใช้ร่วมกันได้เหมือนในเบราว์เซอร์)
  const sc = w.document.createElement("script");
  sc.textContent = readFileSync("public/rebalance-app/app.js", "utf8");
  w.document.body.appendChild(sc);
  await new Promise(r => setTimeout(r, 50));
});

describe("หน้าปรับพอร์ต: พอร์ตผสมสกุลเงิน", () => {
  it("แยกประเภทราคาแต่ละตัวถูก", () => {
    expect(w.eval("[priceKind('MSFT'), priceKind('K-USA-A(A)'), priceKind('PTT.BK')]")).toEqual(["us", "fund", "th"]);
  });
  it("ตัวเงินบาทในพอร์ตดอลลาร์ แปลงด้วยเรต", () => {
    const rate = w.eval("fxRateNow()") as number;
    expect(rate).toBeGreaterThan(0);
    expect(w.eval("aFx(myPortfolio.find(a => a.name === 'MSFT'))")).toBe(1);
    expect(w.eval("aFx(myPortfolio.find(a => a.name === 'PTT.BK'))")).toBeCloseTo(1 / rate, 10);
  });
  it("มูลค่า/ต้นทุนรวม เป็นดอลลาร์ทั้งหมด", () => {
    w.eval("syncAssetValues()");
    const rate = w.eval("fxRateNow()") as number;
    const v = (n: string) => w.eval(`(() => { const a = myPortfolio.find(x => x.name === '${n}'); return [a.value, a.cost]; })()`) as [number, number];
    expect(v("MSFT")).toEqual([4000, 3000]);
    expect(v("K-USA-A(A)")[0]).toBeCloseTo(20000 / rate, 6);
    expect(v("PTT.BK")[1]).toBeCloseTo(3000 / rate, 6);
  });
  it("จำนวนหุ้นที่ต้องซื้อ คิดจากราคาที่แปลงเป็นดอลลาร์แล้ว", () => {
    const rate = w.eval("fxRateNow()") as number;
    expect(w.eval("usdToShares(800, myPortfolio.find(a => a.name === 'MSFT'))")).toBeCloseTo(2, 10);
    expect(w.eval("usdToShares(100, myPortfolio.find(a => a.name === 'PTT.BK'))")).toBeCloseTo(100 / (35 / rate), 6);
  });
  it("ป้ายประเภทพอร์ต = ผสม", () => {
    expect(w.eval("detectPortfolioCur(activePortfolioId, 'USD', true)")).toBe("MIX");
  });
});

describe("หน้าปรับพอร์ต: สูตรตรงกับฝั่งเซิร์ฟเวอร์", () => {
  it("แผนซื้อ 3 ไม้ ให้ราคาเดียวกับ src/lib/buy-plan.ts", () => {
    for (const [p, s, atr] of [[100, [95, 88, 80], 3], [50, [], 1], [230, [228, 210], 9]] as [number, number[], number][]) {
      const app = w.eval(`trancheLevels(${p}, ${JSON.stringify(s)}, ${atr})`) as { price: number }[];
      expect(app.map(x => +x.price.toFixed(6))).toEqual(libTranche(p, s, atr).map(x => +x.price.toFixed(6)));
    }
  });
});

describe("หน้าปรับพอร์ต: NAV กรอกเอง (แหล่งข้อมูลทางการค้าง)", () => {
  const run = (js: string) => w.eval(js);
  it("ค่าที่กรอก (วันใหม่กว่า) ใช้แทนค่าทางการ และถูกบันทึกไว้กับพอร์ต", () => {
    run(`priceCache['K-USA-A(A)'] = { price: 20, at: Date.now(), navDate: '2026-11-25' };
         myPortfolio.find(a => a.name === 'K-USA-A(A)').navManual = { nav: 21.5, date: '2026-12-02' };
         applyManualNav('K-USA-A(A)'); persistPortfolio();`);
    expect(run("getPrice('K-USA-A(A)')")).toBe(21.5);
    expect(run("priceCache['K-USA-A(A)'].manual")).toBe(true);
    expect(run("JSON.parse(localStorage.getItem('myPortfolio')).find(a => a.name === 'K-USA-A(A)').navManual")).toEqual({ nav: 21.5, date: "2026-12-02" });
    expect(run("getCloudPayload().portfolio.find(a => a.name === 'K-USA-A(A)').navManual")).toEqual({ nav: 21.5, date: "2026-12-02" });
  });
  it("ค่าทางการตามทัน (วันเดียวกัน) → ใช้ค่าทางการ แล้วลบค่าที่กรอกทิ้ง", () => {
    run(`priceCache['K-USA-A(A)'] = { price: 21.4, at: Date.now(), navDate: '2026-12-02' };`);
    expect(run("applyManualNav('K-USA-A(A)')")).toBe(true);
    expect(run("getPrice('K-USA-A(A)')")).toBe(21.4);
    expect(run("myPortfolio.find(a => a.name === 'K-USA-A(A)').navManual")).toBeUndefined();
  });
});
