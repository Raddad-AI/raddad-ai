import crypto from "crypto";
import type { DbHelpers } from "../db";

const sha = (k: string) => crypto.createHash("sha256").update(k, "utf8").digest("hex");

/**
 * Platform seed (modules 14–16): approved integration clients and the default notification channel policy.
 * DEV keys (documented for local testing only; only their SHA-256 hash is stored):
 *   dev-hr-key (hr.events) · dev-monitoring-key (monitoring.events) · dev-mail-key (email.inbound) · dev-m365-key (licenses.sync)
 */
export function seedPlatform(h: DbHelpers) {
  const NOW = new Date().toISOString();
  const C = (id: string, name: string, key: string, scopes: string[]) => ({
    id, name, keyHash: sha(key), keyHint: key.slice(-4), scopes, enabled: true, createdAt: NOW, createdById: "u-admin",
  });
  h.col("integrationClients").push(
    C("INT-HR", "HR system (Jisr)", "dev-hr-key", ["hr.events"]),
    C("INT-MON", "Monitoring (Zabbix)", "dev-monitoring-key", ["monitoring.events"]),
    C("INT-MAIL", "Mail gateway (Exchange Online)", "dev-mail-key", ["email.inbound"]),
    C("INT-M365", "Microsoft 365 licensing", "dev-m365-key", ["licenses.sync"]),
  );
  const both = { email: true, teams: true };
  const emailOnly = { email: true, teams: false };
  const teamsOnly = { email: false, teams: true };
  h.col("notificationPolicy").push({
    id: "policy",
    defaults: emailOnly,
    events: {
      "ticket.created": emailOnly, "ticket.assigned": both, "ticket.new_for_team": teamsOnly, "ticket.reply": emailOnly,
      "ticket.resolved": emailOnly, "ticket.escalated": both, "ticket.reopened": both, "approval.requested": both,
      "approval.reminder": both, "approval.rejected": emailOnly, "sla.warning.75": teamsOnly, "sla.breached": both, "task.assigned": both,
    },
  });
}
