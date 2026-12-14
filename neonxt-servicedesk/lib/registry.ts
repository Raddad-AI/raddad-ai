/**
 * Cross-module contracts. Modules register capabilities here instead of importing each other.
 *
 * Known providers (name → signature):
 *  - "assets.openCustodyCount"     (userId: string) => number                 [assets]
 *  - "assets.availableCount"       (assetTypeKey?: string) => number          [assets]
 *  - "licenses.activeAssignments"  (userId: string) => {id,label}[]           [licenses]
 *  - "licenses.revokeAllForUser"   (actor: User, userId: string, reason: string, ticketId?: string) => number  [licenses]
 *  - "vendors.ticketsForRecord"    (ticketId: string) => {id,label,status}[]  [vendors]
 *  - "hr.handleEvent"              (payload: any, actorId: string) => any     [hr]
 *  - "cmdb.ingestEvent"            (payload: any, actorId: string) => any     [cmdb]
 *  - "licenses.importProviderData" (payload: any, actorId: string) => any     [licenses]
 */
import type { User } from "./types";
import type { Lang } from "./i18n";

const g = globalThis as any;
g.__sdProviders ??= {} as Record<string, (...args: any[]) => any>;
g.__sdProfile ??= {} as Record<string, ProfileSection>;
g.__sdDatasets ??= {} as Record<string, Dataset>;

export function provide(name: string, fn: (...args: any[]) => any) {
  g.__sdProviders[name] = fn;
}
/** Returns undefined when no module provides the capability. */
export function query<T = any>(name: string, ...args: any[]): T | undefined {
  const fn = g.__sdProviders[name];
  return fn ? fn(...args) : undefined;
}
export function hasProvider(name: string) {
  return !!g.__sdProviders[name];
}

/** Employee IT profile sections (BR-13-23): licenses, assets, access, tickets… */
export interface ProfileSection {
  key: string;
  order: number;
  title: (lang: Lang) => string;
  rows: (userId: string, viewer: User, lang: Lang) => { label: string; value: string; href?: string; status?: string }[];
}
export function registerProfileSection(s: ProfileSection) {
  g.__sdProfile[s.key] = s;
}
export function profileSections(): ProfileSection[] {
  return Object.values(g.__sdProfile as Record<string, ProfileSection>).sort((a, b) => a.order - b.order);
}

/** Report datasets (BR-15-02): rows MUST already be filtered to what `user` may see. */
export interface DatasetColumn { key: string; labelAr: string; labelEn: string; type: "string" | "number" | "date" | "boolean" }
export interface Dataset {
  key: string;
  labelAr: string;
  labelEn: string;
  permission: string;
  columns: DatasetColumn[];
  rows: (user: User) => Record<string, any>[];
  /** optional link builder for drill-down */
  link?: (row: Record<string, any>) => string | undefined;
}
export function registerDataset(d: Dataset) {
  g.__sdDatasets[d.key] = d;
}
export function datasets(): Dataset[] {
  return Object.values(g.__sdDatasets as Record<string, Dataset>);
}
