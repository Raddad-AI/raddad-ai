/**
 * CMDB & monitoring (Module 10): configuration items with a unique external id, dependency
 * relationships (confirmed / unconfirmed = "Unknown"), impact analysis for incidents & changes
 * (flow 19) and monitoring-event correlation into ONE open incident (flow 20).
 */
import { col, find, nextId, persist } from "../db";
import { nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan, can } from "../rbac";
import { fail } from "../errors";
import { provide, registerDataset } from "../registry";
import { getUser, userName } from "../directory";
import type { Level, Ticket, User } from "../types";
import { TERMINAL_STATUSES } from "../types";
import { addComment, createTicket, getTicket, logEvent, tickets } from "./tickets";
import { registerDemo } from "../seed/demo";

export type CiType = "business_service" | "application" | "server" | "database" | "network_device" | "cloud_resource" | "storage" | "endpoint";
export const CI_TYPES: { key: CiType; ar: string; en: string }[] = [
  { key: "business_service", ar: "خدمة أعمال", en: "Business service" },
  { key: "application", ar: "تطبيق", en: "Application" },
  { key: "server", ar: "خادم", en: "Server" },
  { key: "database", ar: "قاعدة بيانات", en: "Database" },
  { key: "network_device", ar: "جهاز شبكة", en: "Network device" },
  { key: "cloud_resource", ar: "مورد سحابي", en: "Cloud resource" },
  { key: "storage", ar: "تخزين", en: "Storage" },
  { key: "endpoint", ar: "جهاز طرفي", en: "Endpoint" },
];
export const REL_TYPES = ["depends_on", "runs_on", "hosted_on", "connects_to", "uses"] as const;
export type RelType = (typeof REL_TYPES)[number];

export interface CI {
  id: string;
  externalId?: string;
  name: string;
  type: CiType;
  environment: "Production" | "Test" | "Development";
  status: "active" | "retired";
  criticality: Level;
  ownerId?: string;
  teamId?: string;
  branchId?: string;
  attributes: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}
/** `fromId` depends on / runs on `toId` (e.g. Claims service → Claims app → app server). */
export interface CiRelation { id: string; fromId: string; toId: string; type: RelType; confirmed: boolean; source: string; createdAt: string; confirmedAt?: string; confirmedById?: string }
export interface MonitoringRule { id: string; nameAr: string; nameEn: string; order: number; active: boolean; source?: string; types: string[]; minSeverity: Severity; createIncident: boolean; impact: Level; urgency: Level }
export type Severity = "info" | "warning" | "major" | "critical";
const SEV: Record<string, number> = { info: 0, warning: 1, major: 2, critical: 3 };
export interface MonitoringEvent {
  id: string;
  eventId: string;
  source: string;
  ciId?: string;
  type: string;
  severity: Severity;
  recovery: boolean;
  message: string;
  occurredAt: string;
  receivedAt: string;
  outcome: "attached" | "created" | "ignored" | "recovery" | "no_ci";
  incidentId?: string;
  ruleId?: string;
}

export const cis = () => col<CI>("cis");
export const relations = () => col<CiRelation>("ciRelations");
export const monitoringEvents = () => col<MonitoringEvent>("monitoringEvents");
export const monitoringRules = () => col<MonitoringRule>("monitoringRules");
export const getCi = (id?: string) => find<CI>("cis", id);
export const ciTypeLabel = (t: string, lang: "ar" | "en") => { const x = CI_TYPES.find((c) => c.key === t); return x ? (lang === "ar" ? x.ar : x.en) : t; };

// ------------------------------------------------------------------ CIs (flow 19)
export interface CiInput { externalId?: string; name: string; type: CiType; environment?: CI["environment"]; criticality?: Level; ownerId?: string; teamId?: string; branchId?: string; attributes?: Record<string, string> }

/** Register or update a CI. The external id is unique: a matching id updates the existing CI. */
export function upsertCi(actor: User, input: CiInput): { ci: CI; created: boolean } {
  assertCan(actor, "cmdb.manage", "ci", input.externalId ?? "new");
  if (!input.name?.trim()) fail("اسم عنصر التكوين مطلوب", "CI name is required");
  if (!CI_TYPES.some((c) => c.key === input.type)) fail("نوع عنصر التكوين غير صالح", "Invalid CI type");
  const ext = input.externalId?.trim() || undefined;
  const existing = ext ? cis().find((c) => c.externalId?.toLowerCase() === ext.toLowerCase()) : undefined;
  if (!ext && cis().some((c) => c.name.toLowerCase() === input.name.trim().toLowerCase() && c.type === input.type)) fail("يوجد عنصر بنفس الاسم والنوع؛ استخدم المعرّف الخارجي للتحديث", "A CI with the same name and type exists; use the external id to update it");
  const now = nowIso();
  if (existing) {
    const before = JSON.parse(JSON.stringify(existing));
    Object.assign(existing, {
      name: input.name.trim(), type: input.type, environment: input.environment ?? existing.environment, criticality: input.criticality ?? existing.criticality,
      ownerId: input.ownerId ?? existing.ownerId, teamId: input.teamId ?? existing.teamId, branchId: input.branchId ?? existing.branchId,
      attributes: { ...existing.attributes, ...(input.attributes ?? {}) }, updatedAt: now,
    });
    persist();
    audit(actor.id, "cmdb.ci.update", "ci", existing.id, { before, after: existing });
    return { ci: existing, created: false };
  }
  const ci: CI = {
    id: nextId("CI"), externalId: ext, name: input.name.trim(), type: input.type, environment: input.environment ?? "Production", status: "active",
    criticality: input.criticality ?? "Medium", ownerId: input.ownerId, teamId: input.teamId, branchId: input.branchId, attributes: input.attributes ?? {}, createdAt: now, updatedAt: now,
  };
  cis().push(ci);
  persist();
  audit(actor.id, "cmdb.ci.create", "ci", ci.id, { after: ci });
  return { ci, created: true };
}

export function retireCi(actor: User, id: string) {
  assertCan(actor, "cmdb.manage", "ci", id);
  const ci = getCi(id) ?? fail("العنصر غير موجود", "CI not found");
  ci.status = "retired";
  ci.updatedAt = nowIso();
  persist();
  audit(actor.id, "cmdb.ci.retire", "ci", id);
}

// ------------------------------------------------------------------ relationships
function wouldCycle(fromId: string, toId: string) {
  // adding from→to creates a cycle if `from` is reachable downstream from `to`
  const seen = new Set<string>();
  const stack = [toId];
  while (stack.length) {
    const x = stack.pop()!;
    if (x === fromId) return true;
    if (seen.has(x)) continue;
    seen.add(x);
    for (const r of relations()) if (r.fromId === x) stack.push(r.toId);
  }
  return false;
}

export function addRelation(actor: User, fromId: string, toId: string, type: RelType, confirmed: boolean, source = "manual") {
  assertCan(actor, "cmdb.manage", "ci", fromId);
  if (!getCi(fromId) || !getCi(toId)) fail("عنصر التكوين غير موجود", "CI not found");
  if (fromId === toId) fail("لا يمكن ربط العنصر بنفسه", "A CI cannot depend on itself");
  if (!REL_TYPES.includes(type)) fail("نوع العلاقة غير صالح", "Invalid relationship type");
  if (relations().some((r) => r.fromId === fromId && r.toId === toId)) fail("العلاقة موجودة مسبقًا", "Relationship already exists");
  if (wouldCycle(fromId, toId)) fail("العلاقة تُنشئ حلقة اعتماد", "Relationship would create a dependency cycle");
  const r: CiRelation = { id: nextId("REL"), fromId, toId, type, confirmed, source, createdAt: nowIso(), ...(confirmed ? { confirmedAt: nowIso(), confirmedById: actor.id } : {}) };
  relations().push(r);
  persist();
  audit(actor.id, "cmdb.relation.create", "ci", fromId, { after: r });
  return r;
}
export function confirmRelation(actor: User, relId: string) {
  assertCan(actor, "cmdb.manage", "ciRelation", relId);
  const r = find<CiRelation>("ciRelations", relId) ?? fail("العلاقة غير موجودة", "Relationship not found");
  r.confirmed = true;
  r.confirmedAt = nowIso();
  r.confirmedById = actor.id;
  persist();
  audit(actor.id, "cmdb.relation.confirm", "ci", r.fromId, { after: { relId, confirmed: true } });
}
export function removeRelation(actor: User, relId: string) {
  assertCan(actor, "cmdb.manage", "ciRelation", relId);
  const arr = relations();
  const i = arr.findIndex((r) => r.id === relId);
  if (i < 0) fail("العلاقة غير موجودة", "Relationship not found");
  const [r] = arr.splice(i, 1);
  persist();
  audit(actor.id, "cmdb.relation.delete", "ci", r.fromId, { before: r });
}

// ------------------------------------------------------------------ maps & impact (BR-10-01/02)
export interface MapNode { ci: CI; rel?: CiRelation; unknown: boolean; children: MapNode[] }
/** Downstream dependency tree (what `ciId` depends on). */
export function dependencyTree(ciId: string, depth = 6, seen = new Set<string>()): MapNode[] {
  if (depth <= 0 || seen.has(ciId)) return [];
  const next = new Set(seen).add(ciId);
  return relations().filter((r) => r.fromId === ciId).map((r) => ({ ci: getCi(r.toId)!, rel: r, unknown: !r.confirmed, children: dependencyTree(r.toId, depth - 1, next) })).filter((n) => n.ci);
}
/** Upstream tree (who depends on `ciId`). */
export function dependentsTree(ciId: string, depth = 6, seen = new Set<string>()): MapNode[] {
  if (depth <= 0 || seen.has(ciId)) return [];
  const next = new Set(seen).add(ciId);
  return relations().filter((r) => r.toId === ciId).map((r) => ({ ci: getCi(r.fromId)!, rel: r, unknown: !r.confirmed, children: dependentsTree(r.fromId, depth - 1, next) })).filter((n) => n.ci);
}

export interface ImpactItem { ci: CI; unknown: boolean; path: string[] }
/**
 * Potentially affected CIs/services when `ciIds` fail. A result is "unknown" when every path to it
 * crosses at least one unconfirmed relationship (map incomplete → marked, never hidden).
 */
export function impactOf(ciIds: string[]): { services: ImpactItem[]; all: ImpactItem[]; incomplete: boolean } {
  const best = new Map<string, ImpactItem>();
  const queue: { id: string; unknown: boolean; path: string[] }[] = ciIds.filter((id) => getCi(id)).map((id) => ({ id, unknown: false, path: [id] }));
  let incomplete = false;
  while (queue.length) {
    const cur = queue.shift()!;
    for (const r of relations().filter((x) => x.toId === cur.id)) {
      const unknown = cur.unknown || !r.confirmed;
      if (!r.confirmed) incomplete = true;
      const prev = best.get(r.fromId);
      if (cur.path.includes(r.fromId)) continue;
      if (prev && (!prev.unknown || unknown)) continue; // keep the most certain path
      const item = { ci: getCi(r.fromId)!, unknown, path: [...cur.path, r.fromId] };
      if (!item.ci) continue;
      best.set(r.fromId, item);
      queue.push({ id: r.fromId, unknown, path: item.path });
    }
  }
  for (const id of ciIds) best.delete(id);
  const all = Array.from(best.values());
  return { all, services: all.filter((i) => i.ci.type === "business_service"), incomplete };
}

/** Services affected by an incident or change (its own service CIs + upstream impact). */
export function affectedServicesOfTicket(t: Ticket) {
  const ids = t.incident?.affectedCiIds ?? t.change?.affectedCiIds ?? [];
  const imp = impactOf(ids);
  const direct = ids.map(getCi).filter((c): c is CI => !!c && c.type === "business_service").map((ci) => ({ ci, unknown: false, path: [ci.id] }));
  return { services: [...direct, ...imp.services.filter((s) => !direct.some((d) => d.ci.id === s.ci.id))], all: imp.all, incomplete: imp.incomplete };
}

/** Open incidents and changes touching a CI (directly). */
export function ticketsForCi(ciId: string) {
  return tickets().filter((t) => (t.incident?.affectedCiIds ?? []).includes(ciId) || (t.change?.affectedCiIds ?? []).includes(ciId));
}

// ------------------------------------------------------------------ monitoring (BR-10-03, flow 20)
export interface EventPayload { eventId: string; source: string; ciId?: string; ciExternalId?: string; type: string; severity?: Severity; message?: string; occurredAt?: string; recovery?: boolean }

const isOpenIncident = (t?: Ticket) => !!t && t.kind === "incident" && !TERMINAL_STATUSES.includes(t.status) && t.status !== "Resolved";

export function matchRuleFor(e: { source: string; type: string; severity: Severity }) {
  return monitoringRules()
    .filter((r) => r.active && (!r.source || r.source === e.source) && (r.types.length === 0 || r.types.includes(e.type)) && SEV[e.severity] >= SEV[r.minSeverity])
    .sort((a, b) => a.order - b.order)[0];
}

/** Find the open incident correlated with source + CI + type. */
export function openIncidentFor(source: string, ciId: string | undefined, type: string): Ticket | undefined {
  for (const ev of [...monitoringEvents()].reverse()) {
    if (ev.source === source && ev.ciId === ciId && ev.type === type && ev.incidentId) {
      const t = getTicket(ev.incidentId);
      if (isOpenIncident(t)) return t;
    }
  }
  return undefined;
}

export function ingestEvent(payload: EventPayload, actorId: string): { event: MonitoringEvent; duplicate: boolean; incidentId?: string } {
  const actor = getUser(actorId) ?? getUser("u-admin")!;
  if (!payload?.eventId?.trim() || !payload.source?.trim() || !payload.type?.trim()) fail("الحدث يتطلب eventId و source و type", "Event requires eventId, source and type");
  const dup = monitoringEvents().find((e) => e.eventId === payload.eventId.trim() && e.source === payload.source.trim());
  if (dup) return { event: dup, duplicate: true, incidentId: dup.incidentId };
  const ci = payload.ciId ? getCi(payload.ciId) : payload.ciExternalId ? cis().find((c) => c.externalId === payload.ciExternalId) : undefined;
  const sev: Severity = (["info", "warning", "major", "critical"].includes(payload.severity as string) ? payload.severity : "warning") as Severity;
  const ev: MonitoringEvent = {
    id: nextId("MON", 6), eventId: payload.eventId.trim(), source: payload.source.trim(), ciId: ci?.id, type: payload.type.trim(), severity: sev,
    recovery: !!payload.recovery, message: (payload.message ?? "").slice(0, 1000), occurredAt: payload.occurredAt || nowIso(), receivedAt: nowIso(), outcome: "ignored",
  };
  monitoringEvents().push(ev);
  const open = openIncidentFor(ev.source, ev.ciId, ev.type);
  if (open) {
    ev.incidentId = open.id;
    ev.outcome = ev.recovery ? "recovery" : "attached";
    open.incident!.monitoringEventIds = [...(open.incident!.monitoringEventIds ?? []), ev.id];
    logEvent(open.id, actor.id, ev.recovery ? "monitoring.recovery" : "monitoring.event", { note: `${ev.source}/${ev.type} ${ev.eventId}: ${ev.message}` });
    if (ev.recovery) addComment(actor, open.id, `[Monitoring] Recovery signal received (${ev.eventId}). Verify the service before recording restoration – incidents are never closed automatically.`, "internal", "system");
  } else if (!ev.recovery) {
    const rule = matchRuleFor(ev);
    if (rule?.createIncident) {
      ev.ruleId = rule.id;
      const t = createTicket(actor, {
        templateId: "support-incident", channel: "monitoring", skipAudienceCheck: true, impact: rule.impact, urgency: rule.urgency,
        subject: `[${ev.source}] ${ev.type} on ${ci?.name ?? payload.ciExternalId ?? "unknown CI"}`.slice(0, 200),
        form: { category: ci?.type === "network_device" ? "Network" : "Software", affectedService: ci?.name ?? "Unknown", impact: rule.impact, urgency: rule.urgency, description: ev.message || `${ev.type} (${ev.severity})` },
        extra: { incident: { detectedAt: ev.occurredAt, affectedCiIds: ci ? [ci.id] : [], monitoringEventIds: [ev.id] }, tags: ["monitoring"] },
      });
      ev.incidentId = t.id;
      ev.outcome = "created";
    } else if (!ci) ev.outcome = "no_ci";
  }
  persist();
  audit(actor.id, "monitoring.event", "monitoringEvent", ev.id, { after: { eventId: ev.eventId, outcome: ev.outcome, incidentId: ev.incidentId } });
  return { event: ev, duplicate: false, incidentId: ev.incidentId };
}
provide("cmdb.ingestEvent", (payload: EventPayload, actorId: string) => ingestEvent(payload, actorId));

export function saveMonitoringRule(actor: User, input: Omit<MonitoringRule, "id"> & { id?: string }) {
  assertCan(actor, "cmdb.manage", "monitoringRule", input.id ?? "new");
  if (!input.nameAr || !input.nameEn) fail("اسم القاعدة مطلوب", "Rule name is required");
  if (input.id) {
    const r = find<MonitoringRule>("monitoringRules", input.id) ?? fail("القاعدة غير موجودة", "Rule not found");
    const before = { ...r };
    Object.assign(r, input);
    persist();
    audit(actor.id, "monitoring.rule.update", "monitoringRule", r.id, { before, after: r });
    return r;
  }
  const r = { ...input, id: nextId("MRULE", 3) } as MonitoringRule;
  monitoringRules().push(r);
  persist();
  audit(actor.id, "monitoring.rule.create", "monitoringRule", r.id, { after: r });
  return r;
}

// ------------------------------------------------------------------ reports
registerDataset({
  key: "cmdb.cis", labelAr: "عناصر التكوين", labelEn: "Configuration items", permission: "cmdb.view",
  columns: [
    { key: "id", labelAr: "المعرف", labelEn: "ID", type: "string" }, { key: "externalId", labelAr: "المعرف الخارجي", labelEn: "External ID", type: "string" },
    { key: "name", labelAr: "الاسم", labelEn: "Name", type: "string" }, { key: "type", labelAr: "النوع", labelEn: "Type", type: "string" },
    { key: "environment", labelAr: "البيئة", labelEn: "Environment", type: "string" }, { key: "criticality", labelAr: "الأهمية", labelEn: "Criticality", type: "string" },
    { key: "owner", labelAr: "المالك", labelEn: "Owner", type: "string" }, { key: "dependencies", labelAr: "الاعتماديات", labelEn: "Dependencies", type: "number" },
    { key: "unconfirmed", labelAr: "علاقات غير مؤكدة", labelEn: "Unconfirmed links", type: "number" }, { key: "openIncidents", labelAr: "حوادث مفتوحة", labelEn: "Open incidents", type: "number" },
  ],
  rows: (user) => (can(user, "cmdb.view") ? cis().map((c) => ({
    id: c.id, externalId: c.externalId ?? "", name: c.name, type: c.type, environment: c.environment, criticality: c.criticality, owner: userName(c.ownerId, "en"),
    dependencies: relations().filter((r) => r.fromId === c.id).length, unconfirmed: relations().filter((r) => (r.fromId === c.id || r.toId === c.id) && !r.confirmed).length,
    openIncidents: ticketsForCi(c.id).filter(isOpenIncident).length,
  })) : []),
  link: (r) => `/cmdb/${r.id}`,
});

registerDemo("cmdb-monitoring", () => {
  ingestEvent({ eventId: "ZBX-90001", source: "Zabbix", ciExternalId: "srv-claims-db01", type: "disk_space", severity: "major", message: "Disk /data at 93% on claims DB", occurredAt: nowIso() }, "u-admin");
  ingestEvent({ eventId: "ZBX-90002", source: "Zabbix", ciExternalId: "srv-claims-db01", type: "disk_space", severity: "critical", message: "Disk /data at 97% on claims DB", occurredAt: nowIso() }, "u-admin");
  ingestEvent({ eventId: "ZBX-90003", source: "Zabbix", ciExternalId: "sw-core-ruh", type: "cpu_high", severity: "info", message: "CPU 71% on core switch", occurredAt: nowIso() }, "u-admin");
});
