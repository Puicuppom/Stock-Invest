/* ชนิดข้อมูลเสริม สำหรับตรวจหน้าปรับพอร์ต (public/rebalance-app/app.js) เท่านั้น
 * ไม่ถูกรวมเข้ากับแอป Next.js (tsconfig.json exclude โฟลเดอร์นี้) */
export {};

declare global {
  interface Window {
    /** ค่าตั้งจาก /api/rebalance-config (คลาวด์ ฯลฯ) */
    REBALANCE_CONFIG?: Record<string, any>;
    /** ช่องทางราคาสดที่แชร์กับหน้าอื่น (public/live-prices.js) */
    LivePrices?: {
      publish(map: Record<string, any>): void;
      key(symbol: string, market?: string): string;
      all(): Record<string, any>;
      subscribe(fn: (map: Record<string, any>) => void): () => void;
    };
    supabase?: any;
    __revealed?: Record<string, boolean>;
    __pfTypeAutoFixed?: boolean;
    Notification: typeof Notification;
  }
  interface Navigator {
    /** iOS: เปิดจากไอคอนบนหน้าจอโฮม */
    standalone?: boolean;
  }

  /* DOM แบบหลวม: โค้ดนี้หาอิลิเมนต์ด้วย id / selector แล้วใช้ value, checked, style ตรง ๆ
   * → ให้ผลลัพธ์เป็นอิลิเมนต์ฟอร์มทั่วไป ไม่ต้องแปลงชนิดทุกจุด (ยังตรวจชื่อฟังก์ชัน/ตัวแปร/ข้อมูลพอร์ตได้ครบ) */
  type LooseEl = HTMLInputElement & HTMLCanvasElement & HTMLDetailsElement & { [k: string]: any };
  interface Document {
    getElementById(elementId: string): LooseEl | null;
  }
  interface Element {
    closest(selectors: string): LooseEl | null;
  }
  interface ParentNode {
    querySelector(selectors: string): LooseEl | null;
    querySelectorAll(selectors: string): NodeListOf<LooseEl>;
  }
}
