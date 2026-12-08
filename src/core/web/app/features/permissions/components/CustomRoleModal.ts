// Type declarations extracted from the web presentation module.
import type {FormEvent} from "react";
import type {PermissionKey} from "../constants";
import type {PermissionModuleDefinition} from "../dependencies";
import type {ExistingRoleLabelEntry} from "../validation/roleNameValidation";

import type { BaseCustomRole, CustomRoleDefinition, RolePermissionRow } from "../types";
export interface CustomRoleModalProps {
    open: boolean;
    mode: "create" | "edit";
    initialRole?: CustomRoleDefinition | null;
    existingRoles?: readonly ExistingRoleLabelEntry[];
    roleRows?: RolePermissionRow[];
    saving: boolean;
    error: string | null;
    onClose: () => void;
    onSubmit: (values: {
        label: string;
        description: string;
        baseRole: BaseCustomRole;
        permissions: Record<string, boolean>;
    }) => Promise<void> | void;
}