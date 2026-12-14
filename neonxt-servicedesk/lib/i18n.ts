export type Lang = "ar" | "en";
export type T = (ar: string, en: string) => string;
export const makeT = (lang: Lang): T => (ar, en) => (lang === "ar" ? ar : en);

export function fmtDate(iso: string | undefined | null, lang: Lang, calendar: "gregory" | "islamic-umalqura" = "gregory", withTime = true) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  const locale = `${lang === "ar" ? "ar-SA" : "en-GB"}-u-ca-${calendar}-nu-latn`;
  return new Intl.DateTimeFormat(locale, {
    year: "numeric", month: "2-digit", day: "2-digit",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: "Asia/Riyadh",
  }).format(d);
}

export function fmtMinutes(min: number, lang: Lang) {
  const sign = min < 0 ? "-" : "";
  const m = Math.abs(Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  return lang === "ar" ? `${sign}${h}س ${r}د` : `${sign}${h}h ${r}m`;
}

export function fmtMoney(v: number | undefined, currency = "SAR", lang: Lang = "ar") {
  if (v === undefined || v === null || isNaN(v)) return "—";
  return new Intl.NumberFormat(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(v);
}

/** Labels for common enums. */
export const STATUS_LABELS: Record<string, [string, string]> = {
  New: ["جديد", "New"], Assigned: ["مُسند", "Assigned"], InProgress: ["قيد التنفيذ", "In Progress"],
  Pending: ["معلّق", "Pending"], Resolved: ["تم الحل", "Resolved"], Closed: ["مغلق", "Closed"],
  Rejected: ["مرفوض", "Rejected"], Cancelled: ["ملغى", "Cancelled"],
  Critical: ["حرجة", "Critical"], High: ["عالية", "High"], Normal: ["عادية", "Normal"], Low: ["منخفضة", "Low"], Medium: ["متوسطة", "Medium"],
  not_required: ["لا تتطلب موافقة", "Not required"], pending: ["بانتظار الموافقة", "Pending approval"],
  approved: ["معتمد", "Approved"], rejected: ["مرفوض", "Rejected"], no_rule: ["بانتظار مراجعة القاعدة", "Awaiting rule review"],
  request: ["طلب خدمة", "Service request"], incident: ["حادث", "Incident"], change: ["تغيير", "Change"],
  Open: ["مفتوحة", "Open"], Blocked: ["محجوبة", "Blocked"], Done: ["مكتملة", "Done"],
};
export function label(key: string | undefined, lang: Lang) {
  if (!key) return "—";
  const l = STATUS_LABELS[key];
  return l ? (lang === "ar" ? l[0] : l[1]) : key;
}
