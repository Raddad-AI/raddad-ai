/**
 * Demo transactions created through the real engines (so every record obeys business rules).
 * Each module appends its own demo function to DEMO_STEPS via registerDemo().
 */
import { getUser } from "../directory";
import { createTicket, assign, transition, addComment } from "../modules/tickets";
import { decide, approvalRuns } from "../modules/approvals";

const g = globalThis as any;
g.__sdDemo ??= {} as Record<string, () => void>;
/** Modules register demo data builders (run once, after core demo, in registration order). */
export function registerDemo(name: string, fn: () => void) {
  g.__sdDemo[name] = fn;
}

export function seedDemo() {
  const u = (id: string) => getUser(id)!;
  // 1) VPN production request waiting at stage 2 (IT manager)
  const vpn = createTicket(u("u-emp1"), {
    templateId: "access-vpn-new",
    form: { beneficiary: "u-emp1", profile: "Standard", environment: "Production", targetSystem: "Claims", start: "2026-12-15", expiry: "2027-03-15", justification: "Remote support for claims processing" },
    subject: "VPN access for claims system",
  });
  const run = approvalRuns().find((r) => r.ticketId === vpn.id)!;
  decide(u("u-linemgr"), run.id, "approved");
  // 2) incident in progress
  const inc = createTicket(u("u-emp3"), {
    templateId: "support-incident",
    form: { category: "Email", affectedService: "Outlook", impact: "Medium", urgency: "High", description: "Outlook cannot connect since this morning" },
    subject: "Outlook not connecting",
  });
  assign(u("u-supmgr"), inc.id, "u-sp1");
  transition(u("u-sp1"), inc.id, "InProgress");
  addComment(u("u-sp1"), inc.id, "We are checking your mailbox connectivity.", "public");
  addComment(u("u-sp1"), inc.id, "Suspect expired token on Exchange connector.", "internal");
  // 3) network incident routed by automation rule
  createTicket(u("u-emp2"), {
    templateId: "support-network",
    form: { branch: "Jeddah", service: "Internet", device: "Core switch JED", impact: "High", urgency: "High", symptoms: "Branch has no internet connectivity" },
    subject: "Jeddah branch internet down",
  });
  // 4) monitor request pending approval
  createTicket(u("u-emp3"), { templateId: "hw-monitor", form: { quantity: 1, size: "27\"", type: "Standard", reason: "Second screen for CRM" }, subject: "Second monitor" });
  for (const fn of Object.values(g.__sdDemo)) {
    try {
      (fn as () => void)();
    } catch (e) {
      console.error("[demo]", e);
    }
  }
}
