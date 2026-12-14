/**
 * Notification outbox (BR-14-02): in-app + email + Teams.
 * Bodies are built only from public data; internal notes are never passed here.
 * Delivery is simulated with limited retries and a failure log (flow 28).
 */
import { col, nextId, persist } from "./db";
import { nowIso } from "./clock";
import type { Notification } from "./types";
import { getUser } from "./directory";
import { getSettings } from "./settings";
import { query } from "./registry";

export function notify(
  toUserIds: (string | undefined)[],
  event: string,
  subject: string,
  body: string,
  opts: { ticketId?: string; link?: string; channels?: Notification["channel"][] } = {},
) {
  const ids = Array.from(new Set(toUserIds.filter(Boolean))) as string[];
  const channels = opts.channels ?? ["inapp", "email", "teams"];
  const out: Notification[] = [];
  for (const uid of ids) {
    for (const ch of channels) {
      if (ch !== "inapp" && query("notify.channelAllowed", event, ch) === false) continue;
      const n: Notification = {
        id: nextId("NTF", 7),
        channel: ch,
        toUserId: uid,
        event,
        subject,
        body,
        link: opts.link ?? (opts.ticketId ? `/tickets/${opts.ticketId}` : undefined),
        ticketId: opts.ticketId,
        status: ch === "inapp" ? "sent" : "queued",
        attempts: 0,
        createdAt: nowIso(),
        sentAt: ch === "inapp" ? nowIso() : undefined,
      };
      col<Notification>("notifications").push(n);
      out.push(n);
    }
  }
  persist();
  deliverQueued();
  return out;
}

/** Simulated channel delivery. Users without an email fail and are retried up to the configured limit. */
export function deliverQueued() {
  const max = getSettings()?.integrationMaxRetries ?? 3;
  for (const n of col<Notification>("notifications")) {
    if (n.status !== "queued") continue;
    n.attempts += 1;
    const u = getUser(n.toUserId);
    const failing = !u || u.status !== "active" || (n.channel === "email" && !u.email);
    if (!failing) {
      n.status = "sent";
      n.sentAt = nowIso();
    } else {
      n.lastError = !u ? "unknown recipient" : u.status !== "active" ? "recipient inactive" : "missing address";
      if (n.attempts >= max) n.status = "failed";
    }
  }
  persist();
}

export function unreadCount(userId: string) {
  return col<Notification>("notifications").filter((n) => n.toUserId === userId && n.channel === "inapp" && !n.readAt).length;
}
