import { isAdminRole } from "../../core/web/app/shared/roles";
import type { UserProfile } from "../../core/web/app/types";
export {
  ACCOUNTING_STAFF_ONLY_PERMISSIONS,
  ADMIN_ONLY_PERMISSION_SET,
  PERMISSION_DEPENDENCIES,
  enforcePermissionDependencies,
  getPermissionDependents,
  getPermissionPrerequisites,
  getPermissionRestriction,
  isAccountingOnlyPermission,
  isAdminOnlyPermission,
} from "../../core/web/app/features/permissions/dependencies";

type RoleAwareProfile = Pick<UserProfile, "role" | "custom_role_key" | "is_active"> | null | undefined;
type CanCheck = ((permission: string) => boolean) | undefined;

/**
 * Rule 5: Every non-Admin role (built-in Accounting Staff or permission-authorized
 * custom role) can execute treasury/accounting actions when granted the required
 * server-resolved permission. System Admin remains strictly excluded.
 */
export function hasAccountingExecutionAccess(
  profile: RoleAwareProfile,
  can: CanCheck,
  requiredPermission = "navigation.accounting_releases",
): boolean {
  if (!profile || isAdminRole(profile.role) || profile.is_active === false) {
    return false;
  }
  const hasPerm = typeof can === "function" ? can(requiredPermission) : false;
  if (profile.role === "accounting_staff") return hasPerm;
  return Boolean(profile.custom_role_key?.trim()) && hasPerm;
}

/**
 * True when the actor should see Accounting overview/queue affordances (built-in
 * Accounting Staff, or a custom role explicitly granted accounting permissions).
 */
export function hasAccountingOverviewAccess(
  profile: RoleAwareProfile,
  can: CanCheck,
): boolean {
  if (!profile || isAdminRole(profile.role) || profile.is_active === false) {
    return false;
  }
  if (profile.role === "accounting_staff") return true;
  if (!profile.custom_role_key?.trim() || typeof can !== "function") {
    return false;
  }
  return (
    can("navigation.accounting_overview") ||
    can("navigation.accounting_releases") ||
    can("accounting.release_cash") ||
    can("accounting.settle_liquidation")
  );
}

/**
 * True when the actor can open Office Analytics/Reports natively on Mobile
 * (built-in Office Head or a custom role granted `navigation.reports`).
 */
export function hasReportsAccess(
  profile: RoleAwareProfile,
  can: CanCheck,
): boolean {
  if (!profile || isAdminRole(profile.role) || profile.is_active === false) {
    return false;
  }
  const hasPerm = typeof can === "function" ? can("navigation.reports") : false;
  if (profile.role === "head") return hasPerm;
  return Boolean(profile.custom_role_key?.trim()) && hasPerm;
}
