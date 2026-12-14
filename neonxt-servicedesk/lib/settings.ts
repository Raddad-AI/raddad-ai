import { col, persist } from "./db";
import type { Settings } from "./types";

export function getSettings(): Settings {
  return col<Settings>("settings")[0];
}
export function saveSettings(patch: Partial<Settings>) {
  Object.assign(getSettings(), patch);
  persist();
}
