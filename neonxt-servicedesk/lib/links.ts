/** Where a ticket's linked record lives in the UI (ticket.links[].type -> page). */
const ROUTES: Record<string, string> = {
  kb: "/kb/", problem: "/problems/", asset: "/assets/", change: "/changes/",
  licRequest: "/licenses/requests/", vendorTicket: "/vendors/tickets/", purchase: "/vendors/purchases/",
  major: "/incidents/", child: "/incidents/", incident: "/incidents/",
};
export function linkHref(type: string, id: string): string {
  return (ROUTES[type] ?? "/tickets/") + encodeURIComponent(id);
}
