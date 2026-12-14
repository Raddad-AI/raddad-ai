import type { DbHelpers } from "../db";
// Owned by the assets module. Seed files receive helpers and must not import lib/db.

const T0 = "2026-01-01T06:00:00.000Z";

export function seedAssets(h: DbHelpers) {
  const { col } = h;
  // ---------------------------------------------------------------- vendors (names only; module 13 owns contracts)
  col("assetVendors").push(
    { id: "AV-DELL", name: "Dell Technologies" },
    { id: "AV-HP", name: "HP Saudi Arabia" },
    { id: "AV-LEN", name: "Lenovo" },
    { id: "AV-APL", name: "Apple (Jarir)" },
    { id: "AV-SAM", name: "Samsung Gulf" },
    { id: "AV-CIS", name: "Cisco (Al Moammar)" },
    { id: "AV-EXT", name: "Extra Stores" },
  );

  // ---------------------------------------------------------------- asset types (BR-09-08)
  const acc = (...a: string[]) => a;
  const type = (id: string, key: string, nameAr: string, nameEn: string, prefix: string, fields: any[], accessories: string[]) => ({
    id, key, nameAr, nameEn, prefix, active: true, fields, disabledFields: [],
    subStatuses: [
      { key: "imaging", labelAr: "تجهيز النظام", labelEn: "Imaging", active: true },
      { key: "awaiting_parts", labelAr: "بانتظار قطع", labelEn: "Awaiting parts", active: true },
    ],
    handoverTemplate: {
      accessories,
      termsAr: "يقر الموظف باستلام الأصول المذكورة بحالتها الموضحة ويلتزم بالمحافظة عليها وإعادتها عند الطلب أو انتهاء الخدمة.",
      termsEn: "The employee acknowledges receipt of the listed assets in the stated condition and undertakes to keep them safe and return them on request or at end of service.",
    },
    warrantyAlertDays: 30,
    createdAt: T0,
  });
  col("assetTypes").push(
    type("AT-LAP", "laptop", "حاسب محمول", "Laptop", "LAP", [
      { key: "cpu", labelAr: "المعالج", labelEn: "CPU", type: "text", required: true },
      { key: "ram", labelAr: "الذاكرة (GB)", labelEn: "RAM (GB)", type: "number", min: 4, max: 256 },
      { key: "os", labelAr: "نظام التشغيل", labelEn: "Operating system", type: "select", options: [
        { value: "win11", labelAr: "ويندوز 11", labelEn: "Windows 11" }, { value: "macos", labelAr: "ماك", labelEn: "macOS" }, { value: "ubuntu", labelAr: "أوبونتو", labelEn: "Ubuntu" }] },
    ], acc("Charger", "Bag", "Mouse")),
    type("AT-MON", "monitor", "شاشة", "Monitor", "MON", [
      { key: "size", labelAr: "المقاس (بوصة)", labelEn: "Size (inch)", type: "number", min: 15, max: 60 },
    ], acc("Power cable", "HDMI cable")),
    type("AT-MOB", "mobile", "هاتف جوال", "Mobile phone", "MOB", [
      { key: "imei", labelAr: "رقم IMEI", labelEn: "IMEI", type: "text", pattern: "^[0-9]{15}$" },
      { key: "simNo", labelAr: "رقم الشريحة", labelEn: "SIM number", type: "text" },
    ], acc("Charger", "Case")),
    type("AT-DSK", "desktop", "حاسب مكتبي", "Desktop", "DSK", [
      { key: "cpu", labelAr: "المعالج", labelEn: "CPU", type: "text" },
      { key: "ram", labelAr: "الذاكرة (GB)", labelEn: "RAM (GB)", type: "number" },
    ], acc("Keyboard", "Mouse", "Power cable")),
    type("AT-PRN", "printer", "طابعة", "Printer", "PRN", [
      { key: "color", labelAr: "ملونة", labelEn: "Color", type: "checkbox" },
      { key: "ip", labelAr: "عنوان IP", labelEn: "IP address", type: "cidr" },
    ], acc("Power cable", "USB cable")),
    type("AT-NET", "network", "جهاز شبكة", "Network device", "NET", [
      { key: "ports", labelAr: "عدد المنافذ", labelEn: "Ports", type: "number" },
      { key: "mgmtIp", labelAr: "عنوان الإدارة", labelEn: "Management IP", type: "cidr" },
    ], acc("Rack kit", "Console cable")),
  );

  // ---------------------------------------------------------------- assets (BR-09-05)
  let n = 0;
  const A = (typeId: string, brand: string, model: string, vendor: string, cost: number, branchId: string, location: string, o: any = {}) => {
    n++;
    const t = col("assetTypes").find((x: any) => x.id === typeId)!;
    const tag = `${t.prefix}-${String(n).padStart(4, "0")}`;
    col("assets").push({
      id: h.nextId("AST"), tag, barcode: `BC${100000 + n}`, serial: `SN-${brand.slice(0, 3).toUpperCase()}-${7000 + n}`,
      typeId, brand, model, specs: o.specs ?? "", vendor, cost, purchaseDate: o.purchaseDate ?? "2025-03-10", warrantyEnd: o.warrantyEnd ?? "2028-03-10",
      branchId, location, allocation: "Available", condition: o.condition ?? "Good", service: o.service ?? "Ready",
      inspectionPassed: o.inspectionPassed ?? true, custom: o.custom ?? {}, createdAt: T0, createdById: "u-admin",
    });
  };
  // Riyadh
  A("AT-LAP", "Dell", "Latitude 5440", "Dell Technologies", 5200, "BR-RUH", "HQ – IT store", { condition: "New", custom: { cpu: "i7-1365U", ram: 16, os: "win11" } });
  A("AT-LAP", "Dell", "Latitude 5440", "Dell Technologies", 5200, "BR-RUH", "HQ – IT store", { custom: { cpu: "i7-1365U", ram: 16, os: "win11" } });
  A("AT-LAP", "Lenovo", "ThinkPad T14", "Lenovo", 4900, "BR-RUH", "HQ – IT store", { custom: { cpu: "i5-1345U", ram: 16, os: "win11" }, warrantyEnd: "2027-01-05" });
  A("AT-LAP", "Apple", "MacBook Pro 14", "Apple (Jarir)", 9800, "BR-RUH", "HQ – IT store", { condition: "New", custom: { cpu: "M3 Pro", ram: 18, os: "macos" } });
  A("AT-LAP", "HP", "EliteBook 840", "HP Saudi Arabia", 4700, "BR-RUH", "HQ – IT store", { condition: "Damaged", inspectionPassed: false, service: "Inspection" });
  A("AT-MON", "Dell", "P2723D", "Dell Technologies", 1100, "BR-RUH", "HQ – IT store", { custom: { size: 27 } });
  A("AT-MON", "Dell", "P2723D", "Dell Technologies", 1100, "BR-RUH", "HQ – IT store", { custom: { size: 27 } });
  A("AT-MON", "Samsung", "S24R350", "Samsung Gulf", 650, "BR-RUH", "HQ – Floor 3", { custom: { size: 24 } });
  A("AT-MOB", "Apple", "iPhone 15", "Apple (Jarir)", 3900, "BR-RUH", "HQ – IT store", { condition: "New", custom: { imei: "356789012345671" } });
  A("AT-MOB", "Samsung", "Galaxy S24", "Samsung Gulf", 3400, "BR-RUH", "HQ – IT store", { custom: { imei: "356789012345672" } });
  A("AT-DSK", "HP", "ProDesk 600", "HP Saudi Arabia", 3100, "BR-RUH", "HQ – Floor 2", { purchaseDate: "2021-02-01", warrantyEnd: "2024-02-01", condition: "Fair" });
  A("AT-PRN", "HP", "LaserJet M507", "HP Saudi Arabia", 2400, "BR-RUH", "HQ – Floor 2", { custom: { color: false, ip: "10.10.2.50" } });
  A("AT-NET", "Cisco", "Catalyst 9200", "Cisco (Al Moammar)", 14500, "BR-RUH", "HQ – Data center", { custom: { ports: 48, mgmtIp: "10.10.0.2" } });
  A("AT-MOB", "Samsung", "Galaxy A55", "Samsung Gulf", 1600, "BR-RUH", "HQ – IT store", { service: "Lost", inspectionPassed: false });
  A("AT-DSK", "Dell", "OptiPlex 7010", "Dell Technologies", 2900, "BR-RUH", "HQ – IT store", { purchaseDate: "2019-05-01", warrantyEnd: "2022-05-01", service: "Retired", condition: "Damaged", inspectionPassed: false });
  // Jeddah
  A("AT-LAP", "Lenovo", "ThinkPad E14", "Lenovo", 3800, "BR-JED", "Jeddah – IT room", { custom: { cpu: "i5-1335U", ram: 8, os: "win11" } });
  A("AT-LAP", "Dell", "Vostro 3520", "Dell Technologies", 3100, "BR-JED", "Jeddah – IT room", { custom: { cpu: "i5-1235U", ram: 8, os: "win11" }, warrantyEnd: "2027-01-02" });
  A("AT-MON", "HP", "E24 G5", "HP Saudi Arabia", 800, "BR-JED", "Jeddah – IT room", { custom: { size: 24 } });
  A("AT-MOB", "Apple", "iPhone 14", "Apple (Jarir)", 3200, "BR-JED", "Jeddah – IT room", { custom: { imei: "356789012345673" } });
  A("AT-PRN", "HP", "Color LaserJet M454", "HP Saudi Arabia", 2900, "BR-JED", "Jeddah – Reception", { custom: { color: true, ip: "10.20.1.40" } });
  A("AT-NET", "Cisco", "Meraki MX68", "Cisco (Al Moammar)", 6200, "BR-JED", "Jeddah – Comms room", { custom: { ports: 12, mgmtIp: "10.20.0.1" } });
  // Dammam
  A("AT-LAP", "HP", "ProBook 450", "HP Saudi Arabia", 3600, "BR-DMM", "Dammam – IT room", { custom: { cpu: "i5-1334U", ram: 16, os: "win11" } });
  A("AT-MON", "Samsung", "S27C390", "Samsung Gulf", 700, "BR-DMM", "Dammam – IT room", { custom: { size: 27 } });
  A("AT-DSK", "Lenovo", "ThinkCentre M70", "Lenovo", 2700, "BR-DMM", "Dammam – Floor 1", { custom: { cpu: "i5-12400", ram: 16 } });
  A("AT-NET", "Cisco", "Catalyst 1000", "Cisco (Al Moammar)", 4200, "BR-DMM", "Dammam – Comms room", { custom: { ports: 24, mgmtIp: "10.30.0.2" } });
  A("AT-MOB", "Samsung", "Galaxy S23", "Samsung Gulf", 2900, "BR-DMM", "Dammam – IT room", { condition: "Fair" });

  // ---------------------------------------------------------------- consumables (BR-09-02/03)
  const I = (id: string, sku: string, nameAr: string, nameEn: string, unit: string, branchId: string, balance: number, reorderThreshold: number, reorderQty: number) =>
    col("inventoryItems").push({ id, sku, nameAr, nameEn, unit, branchId, balance, reorderThreshold, reorderQty, active: true, createdAt: T0 });
  I("INV-HDMI", "CBL-HDMI-2M", "كيبل HDMI ‏2م", "HDMI cable 2m", "pcs", "BR-RUH", 10, 3, 20);
  I("INV-USBC", "CBL-USBC", "كيبل USB-C", "USB-C cable", "pcs", "BR-RUH", 25, 5, 30);
  I("INV-TNR", "TNR-M507", "حبر طابعة M507", "Toner HP 89A (M507)", "pcs", "BR-RUH", 4, 3, 10);
  I("INV-MOUSE", "MSE-USB", "فأرة USB", "USB mouse", "pcs", "BR-RUH", 12, 4, 20);
  I("INV-MOUSE-J", "MSE-USB", "فأرة USB", "USB mouse", "pcs", "BR-JED", 6, 4, 10);
  I("INV-TNR-J", "TNR-M454", "حبر طابعة ملون M454", "Color toner M454", "pcs", "BR-JED", 2, 2, 8);
}
