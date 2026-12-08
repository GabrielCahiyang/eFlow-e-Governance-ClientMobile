// Type declarations extracted from the web presentation module.
import type {ReactElement} from "react";
import type {ReactNode} from "react";
import type {ActionBlockerInput} from "../action-blockers";
import type {ActionBlockerItem} from "../action-blockers";

export interface WorkspaceAction {
    id: string;
    label: string;
    icon?: ReactNode;
    children?: WorkspaceAction[];
    disabled?: boolean;
    disabledReason?: string;
    blockers?: ActionBlockerInput;
    variant?: "default" | "destructive";
    onSelect: () => void;
}