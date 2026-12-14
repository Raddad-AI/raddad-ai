import type { DbHelpers } from "../db";
import { seedCore } from "./core";
import { seedItsm } from "./itsm";
import { seedAssets } from "./assets";
import { seedLicenses } from "./licenses";
import { seedWorkforce } from "./workforce";
import { seedPlatform } from "./platform";

/** Static reference/master data. Demo transactions are created through the engines in lib/seed/demo.ts. */
export function seedAll(h: DbHelpers) {
  seedCore(h);
  seedItsm(h);
  seedAssets(h);
  seedLicenses(h);
  seedWorkforce(h);
  seedPlatform(h);
}
