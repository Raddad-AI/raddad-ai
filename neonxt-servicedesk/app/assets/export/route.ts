import "@/lib/boot";
import { currentUser } from "@/lib/session";
import { can } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { toCsv } from "@/lib/modules/tickets";
import { assetRow, filterAssets } from "@/lib/modules/assets";
import { pickFilter } from "../_shared";

/** BR-09-22 Excel (CSV) export of the filtered register, limited to the caller's permissions. */
export function GET(req: Request) {
  const user = currentUser();
  if (!user || !can(user, "asset.view") || !can(user, "export")) return new Response("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
  const rows = filterAssets(user, pickFilter(sp)).map(assetRow);
  const cols = ["tag", "serial", "barcode", "type", "brand", "model", "vendor", "cost", "purchaseDate", "warrantyEnd", "branch", "location", "allocation", "condition", "service", "holder", "holderNo", "custodyId"] as const;
  audit(user.id, "asset.export", "asset", "*", { detail: `${rows.length} rows` });
  return new Response("﻿" + toCsv([cols as unknown as string[], ...rows.map((r) => cols.map((c) => (r as any)[c]))]), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=assets.csv" },
  });
}
