/**
 * Imports every module once so hooks, guards, jobs and attachment viewers are registered,
 * then creates demo transactions the first time the database is seeded.
 */
import { db, persist } from "./db";
import { registerAttachmentViewer } from "./modules/attachments";
import { canView, getTicket } from "./modules/tickets";
import "./modules/approvals";
import "./modules/automation";
import "./modules/incidents";
import "./modules/problems";
import "./modules/knowledge";
import "./modules/changes";
import "./modules/cmdb";
import "./modules/assets";
import "./modules/inventory";
import "./modules/custody";
import "./modules/vendors";
import "./modules/licenses";
import "./modules/hr";
import "./modules/itasks";
import "./modules/integrations";
import "./modules/reports";
import "./modules/admin";
import { seedDemo } from "./seed/demo";

registerAttachmentViewer("ticket", (u, id) => {
  const t = getTicket(id);
  return !!t && canView(u, t);
});

export function ensureBooted() {
  const d = db();
  if (!(d.meta as any).demoSeeded) {
    (d.meta as any).demoSeeded = true;
    try {
      seedDemo();
    } catch (e) {
      console.error("[demo seed]", e);
    }
    persist();
  }
}
ensureBooted();
