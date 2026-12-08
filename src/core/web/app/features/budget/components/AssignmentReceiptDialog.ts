// Type declarations extracted from the web presentation module.
import type {FormEvent} from "react";

import type { ReceiptItem, WorkCashAssignment } from "../types";
export interface AssignmentReceiptDialogProps {
    assignment: WorkCashAssignment;
    workTitle: string;
    perReceiptLimit?: number;
    allowReceiptLimitOverride?: boolean;
    allowReceiptOverride?: boolean;
    onSaved: () => Promise<void>;
    onClose: () => void;
}