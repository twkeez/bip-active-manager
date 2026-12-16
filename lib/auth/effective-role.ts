import { getAppMode, type AppMode } from "@/lib/auth/app-mode";
import type { UserRole } from "@/lib/auth/profile";

/**
 * Where a given role lands after login and from the app root. Admins land on
 * the Response Report (Tom's daily view since the Dashboard was retired,
 * 2026-09-26). Everyone else, and everyone on the team build (where the
 * report does not exist), lands on the client homescreen.
 */
export function landingPathForRole(role: UserRole, mode: AppMode = getAppMode()): string {
  return role === "admin" && mode === "full" ? "/home" : "/dashboard/clients";
}
