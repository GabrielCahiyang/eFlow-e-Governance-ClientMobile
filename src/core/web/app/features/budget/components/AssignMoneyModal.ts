// Type declarations extracted from the web presentation module.
import type {FormEvent} from "react";
import type {UnifiedFundingOption} from "../selectors/workCashPools";

import type { TaskCashPools, TaskFundingContext, WorkCashAssignment } from "../types";
export interface AssignMoneyModalProps {
    taskTitle: string;
    context: TaskFundingContext;
    pools: TaskCashPools;
    initialTarget?: {
        kind: "task";
    } | {
        kind: "subtask";
        subtaskId: string;
    };
    lockTarget?: boolean;
    onChanged: () => Promise<void>;
    onClose: () => void;
}