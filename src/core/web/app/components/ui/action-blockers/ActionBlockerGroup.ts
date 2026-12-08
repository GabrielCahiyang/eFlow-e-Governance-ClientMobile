// Type declarations extracted from the web presentation module.
import type {ReactNode} from "react";

import type { ActionBlockerInput } from "./types";
export interface ActionBlockerGroupProps {
    /** Human-readable name of the guarded action (shown in the Blockers Modal header). */
    actionLabel: string;
    /** String, array of strings, or structured ActionBlockerItem list. Empty/falsy hides the Stop button. */
    blockers?: ActionBlockerInput;
    /** Suppresses the Stop button during in-flight async loading/saving states. */
    busy?: boolean;
    /** Use compact icon-only red Stop trigger for tight table cells or small icon toolbars. */
    compact?: boolean;
    /** Trigger sizing to visually align with small or standard action buttons. */
    size?: "sm" | "md";
    /** Optional live recheck handler inside the Blockers Modal. */
    onRefresh?: () => void;
    refreshing?: boolean;
    /** Optional extra class on the inline wrapper. */
    className?: string;
    children: ReactNode;
}