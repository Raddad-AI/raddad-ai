/** Report builders shared by the reports page and CSV export (BR-13-34..37). Rows respect cost permission. */
import { can } from "@/lib/rbac";
import { getDept, getBranch, getUser } from "@/lib/directory";
import type { User } from "@/lib/types";
import * as L from "@/lib/modules/licenses";
import { getVendor, daysTo } from "@/lib/modules/vendors";

export const REPORTS = ["register", "seats", "usage", "discrepancies", "departed", "sync", "cost", "renewals", "savings"] as const;
export type ReportKey = (typeof REPORTS)[number];
export const COST_REPORTS: ReportKey[] = ["cost", "savings"];

export function buildReport(user: User, r: ReportKey, by: "employee" | "department" | "costCenter" = "department"): { head: string[]; rows: (string | number | null | undefined)[][]; note?: string } {
  const cost = can(user, "license.cost.view");
  const r1 = (n: number) => Math.round(n * 100) / 100;
  switch (r) {
    case "register":
      return { head: ["id", "vendor", "product/plan", "subjectType", "employeeNo/asset", "employee", "department", "branch", "status", "assignedAt", "verifiedAt", "verificationSource", "revokedAt", "revokeReason", "transferredFrom"],
        rows: L.assignments().map((a) => { const p = L.getPlan(a.planId); return [a.id, getVendor(L.getProduct(p?.productId)?.vendorId)?.name, L.planLabel(a.planId), a.subjectType, a.employeeNo ?? a.assetTag, getUser(a.userId)?.nameEn, getDept(a.departmentId)?.nameEn, getBranch(a.branchId)?.nameEn, a.status, a.assignedAt, a.verifiedAt, a.verificationSource, a.revokedAt, a.revokeReason, a.transferredFromId]; }) };
    case "seats":
      return { head: ["model", "plan", "purchased", "valid", "assigned", "reserved", "available", "expired", "suspended", "allocation%", "lastUpdate", "sources"],
        rows: L.planRows().sort((a, b) => a.plan.unit.localeCompare(b.plan.unit)).map((x) => [`${x.plan.unit}/${x.plan.billingCycle}`, L.planLabel(x.plan.id), x.counts.purchased, x.counts.valid, x.counts.assigned, x.counts.reserved, x.counts.available, x.counts.expired, x.counts.suspended, x.counts.valid ? x.allocationPct : null, x.lastUpdate, x.sources.join(" ")]),
        note: "Utilisation is computed per plan within its license model – never aggregated across models." };
    case "usage":
      return { head: ["plan", "active seats", "used", "unused", "no trusted data", "usage%"], rows: L.planRows().map((x) => [L.planLabel(x.plan.id), x.counts.assigned, x.usage.active, x.usage.unused, x.usage.unknown, x.usage.usagePct ?? "not available"]),
        note: "Unassigned seats (valid − assigned) are reported separately from assigned-but-unused seats; unused requires trusted activity data over the measurement period." };
    case "discrepancies":
      return { head: ["id", "type", "plan", "details", "status", "detectedAt", "settledBy", "resolution"], rows: L.discrepancies().map((d) => [d.id, d.type, L.planLabel(d.planId), d.details, d.status, d.detectedAt, getUser(d.settledById)?.nameEn, d.resolution]) };
    case "departed":
      return { head: ["id", "employee", "plan", "status", "revokeReason"], rows: L.departedRows().map((a) => [a.id, getUser(a.userId)?.nameEn, L.planLabel(a.planId), a.status, a.revokeReason]) };
    case "sync":
      return { head: ["run", "source", "at", "status", "error", "received", "created", "updated", "removed"], rows: L.syncRuns().map((s) => [s.id, s.source, s.at, s.status, s.error, s.received, s.created, s.updated, s.removed]) };
    case "cost":
      if (!cost) return { head: ["info"], rows: [["No permission to view cost"]] };
      return { head: [by, "seats", "monthly SAR", "annual SAR", "basis"], rows: L.costDistribution(by).map((x) => [by === "department" ? getDept(x.key)?.nameEn ?? x.key : x.key, x.seats, r1(x.monthly), r1(x.annual), x.basis]),
        note: "Actual = invoiced in ERP (invoice ref); estimated = contract/list price. FX per settings." };
    case "renewals":
      return { head: ["contract", "vendor", "renewalDate", "daysLeft", "owner", "obligations", "decision"], rows: L.upcomingRenewals(365).map((c) => [c.number, getVendor(c.vendorId)?.name, c.renewalDate.slice(0, 10), daysTo(c.renewalDate), getUser(c.ownerId)?.nameEn, c.obligations, c.decisions.at(-1)?.decision]) };
    case "savings":
      if (!cost) return { head: ["info"], rows: [["No permission to view cost"]] };
      return { head: ["plan", "unassigned seats", "unused seats (trusted)", "seat monthly SAR", "potential annual saving SAR", "next renewal"], rows: L.savings().map((s) => [s.label, s.unassigned, s.unused, r1(s.seatMonthly), r1(s.annualSaving), s.renewal?.slice(0, 10)]),
        note: "Assumptions: unassigned and verified-unused seats could be removed at the next renewal at the current seat price; perpetual licenses excluded; no saving claimed without trusted usage data." };
  }
}
