import { col, find } from "./db";
import type { Branch, Department, Team, User } from "./types";

export const users = () => col<User>("users");
export const getUser = (id?: string | null) => find<User>("users", id ?? undefined);
export const getDept = (id?: string | null) => find<Department>("departments", id ?? undefined);
export const getBranch = (id?: string | null) => find<Branch>("branches", id ?? undefined);
export const getTeam = (id?: string | null) => find<Team>("teams", id ?? undefined);
export const teams = () => col<Team>("teams");
export const departments = () => col<Department>("departments");
export const branches = () => col<Branch>("branches");

export function userName(id: string | undefined | null, lang: "ar" | "en" = "ar") {
  const u = getUser(id);
  if (!u) return id === "system" ? (lang === "ar" ? "النظام" : "System") : "—";
  return lang === "ar" ? u.nameAr : u.nameEn;
}
export function usersWithGroup(group: string) {
  return users().filter((u) => u.status === "active" && u.approverGroups.includes(group as any));
}
export function teamsManagedBy(userId: string) {
  return teams().filter((t) => t.managerId === userId);
}
export function isTeamMember(userId: string, teamId?: string) {
  const t = getTeam(teamId);
  return !!t && (t.memberIds.includes(userId) || t.managerId === userId);
}
