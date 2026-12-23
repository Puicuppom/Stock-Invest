// @ts-check
/* ตรวจชนิดข้อมูลด้วย TypeScript (ไม่ต้องคอมไพล์ · เบราว์เซอร์รันไฟล์นี้ตรง ๆ เหมือนเดิม)
 * คำสั่ง: npm run typecheck:rebalance · รันอัตโนมัติก่อน build ทุกครั้ง */
/** @typedef {'stock' | 'etf' | 'fund' | 'cash' | string} AssetKind */
/**
 * @typedef {object} Asset  สินทรัพย์ 1 แถวในพอร์ต (เก็บใน localStorage/คลาวด์)
 * @property {string} name        ตัวย่อหุ้น / รหัสกองทุน / USD / THB
 * @property {AssetKind} [kind]
 * @property {string} [group]     กลุ่มเป้าหมาย (income / growth / cash …)
 * @property {number} shares      จำนวนหุ้น/หน่วย (เงินสด = จำนวนเงิน)
 * @property {number} avgCost     ทุนเฉลี่ยต่อหน่วย · สกุลของตัวนั้น (กองทุน/หุ้นไทย = บาท)
 * @property {number} target      เป้า % ของพอร์ต
 * @property {number} [price]     ราคาล่าสุด · สกุลของตัวนั้น (คำนวณ ไม่ได้เก็บ)
 * @property {number} [value]     มูลค่า · สกุลของพอร์ต (คำนวณ)
 * @property {number} [cost]      ต้นทุนรวม · สกุลของพอร์ต (คำนวณ)
 * @property {number} [peakValue]
 * @property {boolean[]} [tiersDone]
 * @property {string} [role]
 * @property {number} [_legacyValue] ข้อมูลรุ่นเก่าที่เก็บเป็นมูลค่า → แปลงเป็นจำนวนหุ้นเมื่อได้ราคา
 * @property {boolean} [_combo]      แถวเงินสดรวม (USD+THB) ที่สร้างตอนแสดงผล
 * @property {Asset[]} [_parts]
 * @property {{ nav: number, date: string }} [navManual]  NAV ที่กรอกเองจากแอปธนาคาร (ตอนแหล่งข้อมูลค้าง) · ค่าทางการตามทันเมื่อไหร่ลบทิ้งเอง
 */
/**
 * @typedef {object} PriceEntry  ราคาที่จำไว้ (priceCache:v1) ต่อ 1 ตัว
 * @property {number} price
 * @property {number} [at]
 * @property {boolean} [error]
 * @property {string} [navDate]   มี = กองทุนไทย (NAV)
 * @property {boolean} [manual]   NAV นี้กรอกเอง (ไม่ใช่ค่าทางการ)
 * @property {number} [analysisAt] มี = เคยได้ข้อมูลแบบหุ้น
 * @property {string} [marketState]
 * @property {number} [changePercent]
 * @property {{ price: number, changePercent?: number, session?: string } | null} [ext]  ราคาก่อนเปิด/หลังปิด
 * @property {{ analystTarget?: number } & Record<string, any>} [fairValue]  เป้านักวิเคราะห์ ฯลฯ
 * @property {Record<string, { p: number, k: string, l: string }[]> | null} [srAll]  แนวรับ/ต้านทุกระดับต่อโหมด
 * @property {number | null} [atr]
 */
