/**
 * Automation rule engine (BR-05-04, flow 10): load enabled rules in order, evaluate AND/OR
 * conditions, execute authorized actions, audit the result, honour "stop processing".
 * A rule can only be enabled after a successful dry-run test against a real ticket.
 */
import { col, find, insert, persist } from "../db";
import { nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan } from "../rbac";
import { fail } from "../errors";
import { notify } from "../notify";
import { getTeam } from "../directory";
import type { Priority, Ticket, User } from "../types";
import { PRIORITIES } from "../types";
import { evalCondition, type Condition } from "./forms";

export type AutomationTrigger = "created" | "updated" | "timer";
export type AutomationAction =
  | { type: "set_team"; value: string }
  | { type: "set_priority"; value: Priority }
  | { type: "add_tag"; value: string }
  | { type: "notify_team" }
  | { type: "notify_user"; value: string };

export interface AutomationRule {
  id: string;
  nameAr: string;
  nameEn: string;
  order: number;
  enabled: boolean;
  trigger: AutomationTrigger;
  conditionMode: "and" | "or";
  conditions: Condition[];
  actions: AutomationAction[];
  stopProcessing: boolean;
  updatedAt: string;
  testedAt?: string;
  lastTest?: { ticketId: string; matched: boolean; detail: string[] };
  runs: number;
}
export const automationRules = () => col<AutomationRule>("automationRules");

function ctx(t: Ticket) {
  return { ...t, templateKey: (t as any).templateKey, form: t.formData };
}

export function evaluate(rule: AutomationRule, t: Ticket) {
  const c = ctx(t);
  const results = rule.conditions.map((cond) => ({ cond, ok: evalCondition(cond, c) }));
  const matched = rule.conditions.length === 0 ? true : rule.conditionMode === "and" ? results.every((r) => r.ok) : results.some((r) => r.ok);
  return { matched, results };
}

function applyAction(a: AutomationAction, t: Ticket): string {
  switch (a.type) {
    case "set_team":
      if (!getTeam(a.value)) return `skip: team ${a.value} not found`;
      if (t.assigneeId) return `skip: ticket already owned`;
      t.teamId = a.value;
      return `team → ${a.value}`;
    case "set_priority":
      if (!PRIORITIES.includes(a.value)) return `skip: invalid priority`;
      t.priority = a.value;
      return `priority → ${a.value}`;
    case "add_tag":
      if (!t.tags.includes(a.value)) t.tags.push(a.value);
      return `tag + ${a.value}`;
    case "notify_team": {
      const team = getTeam(t.teamId);
      notify(team ? [team.managerId, ...team.memberIds] : [], "automation.notify", `Ticket ${t.id}`, `${t.subject}`, { ticketId: t.id });
      return `notified team`;
    }
    case "notify_user":
      notify([a.value], "automation.notify", `Ticket ${t.id}`, `${t.subject}`, { ticketId: t.id });
      return `notified ${a.value}`;
  }
}

/** Runs all enabled rules for a trigger. Returns ids of rules that fired. */
export function runAutomation(trigger: AutomationTrigger, t: Ticket): string[] {
  const fired: string[] = [];
  const rules = automationRules().filter((r) => r.enabled && r.trigger === trigger).sort((a, b) => a.order - b.order);
  for (const r of rules) {
    const { matched } = evaluate(r, t);
    if (!matched) continue;
    const before = { teamId: t.teamId, priority: t.priority, tags: [...t.tags] };
    const detail = r.actions.map((a) => applyAction(a, t));
    r.runs += 1;
    fired.push(r.id);
    audit("system", "automation.run", "ticket", t.id, { before, after: { teamId: t.teamId, priority: t.priority, tags: t.tags }, detail: `${r.id}: ${detail.join("; ")}` });
    if (r.stopProcessing) break;
  }
  persist();
  return fired;
}

/** Dry run: no changes are saved. */
export function testRule(actor: User, ruleId: string, ticketId: string) {
  assertCan(actor, "automation.manage", "automationRule", ruleId);
  const r = find<AutomationRule>("automationRules", ruleId) ?? fail("القاعدة غير موجودة", "Rule not found");
  const t = find<Ticket>("tickets", ticketId) ?? fail("التذكرة غير موجودة", "Ticket not found");
  const clone: Ticket = JSON.parse(JSON.stringify(t));
  const { matched, results } = evaluate(r, clone);
  const detail = results.map((x) => `${x.cond.field} ${x.cond.op} ${JSON.stringify(x.cond.value ?? "")}: ${x.ok ? "✔" : "✘"}`);
  if (matched) {
    for (const a of r.actions) {
      if (a.type === "notify_team" || a.type === "notify_user") detail.push(`would ${a.type}`);
      else detail.push("would " + applyAction(a, clone));
    }
  }
  r.lastTest = { ticketId, matched, detail };
  r.testedAt = nowIso();
  persist();
  audit(actor.id, "automation.test", "automationRule", r.id, { after: r.lastTest });
  return r.lastTest;
}

export function saveAutomationRule(actor: User, input: Omit<AutomationRule, "id" | "updatedAt" | "runs" | "enabled" | "testedAt" | "lastTest"> & { id?: string }) {
  assertCan(actor, "automation.manage", "automationRule", input.id ?? "new");
  if (!input.actions.length) fail("أضف إجراءً واحدًا على الأقل", "Add at least one action");
  if (input.id) {
    const r = find<AutomationRule>("automationRules", input.id) ?? fail("القاعدة غير موجودة", "Rule not found");
    const before = JSON.parse(JSON.stringify(r));
    Object.assign(r, input, { updatedAt: nowIso(), enabled: false, testedAt: undefined }); // edits require a new test
    persist();
    audit(actor.id, "automation.update", "automationRule", r.id, { before, after: r });
    return r;
  }
  const r = insert<AutomationRule>("automationRules", { ...input, enabled: false, runs: 0, updatedAt: nowIso() } as any, "AUTO");
  audit(actor.id, "automation.create", "automationRule", r.id, { after: r });
  return r;
}

export function setRuleEnabled(actor: User, ruleId: string, enabled: boolean) {
  assertCan(actor, "automation.manage", "automationRule", ruleId);
  const r = find<AutomationRule>("automationRules", ruleId) ?? fail("القاعدة غير موجودة", "Rule not found");
  if (enabled && (!r.testedAt || r.testedAt < r.updatedAt)) fail("يجب اختبار القاعدة بعد آخر تعديل قبل تفعيلها", "The rule must be tested after its last change before it can be enabled");
  r.enabled = enabled;
  persist();
  audit(actor.id, enabled ? "automation.enable" : "automation.disable", "automationRule", r.id);
}
