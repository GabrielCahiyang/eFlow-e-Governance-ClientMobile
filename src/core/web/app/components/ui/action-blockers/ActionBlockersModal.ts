// Type declarations extracted from the web presentation module.


import type { ActionBlockerCategory, ActionBlockerItem } from "./types";
export interface ActionBlockersModalProps {
    open: boolean;
    actionLabel: string;
    blockers: ActionBlockerItem[];
    onClose: () => void;
    onRefresh?: () => void;
    refreshing?: boolean;
}