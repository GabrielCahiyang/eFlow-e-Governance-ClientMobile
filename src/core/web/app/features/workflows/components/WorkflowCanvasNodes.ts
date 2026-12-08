// Type declarations extracted from the web presentation module.
import type {Node} from "@xyflow/react";
import type {NodeProps} from "@xyflow/react";

import type { WorkflowApprovalPolicy, WorkflowJoinPolicy, WorkflowLayoutDirection, WorkflowNodeType, } from "../types";
export interface WorkflowCanvasNodeData extends Record<string, unknown> {
    label: string;
    nodeType: WorkflowNodeType;
    roleLabel?: string;
    isDynamicSubRole?: boolean;
    dynamicBadge?: string;
    escalationBadge?: string | null;
    staffCount?: number;
    approvalPolicy?: WorkflowApprovalPolicy;
    slaLabel?: string | null;
    joinPolicy?: WorkflowJoinPolicy;
    incomingCount?: number;
    thresholdAmount?: number | null;
    thresholdOp?: string;
    monetaryLocked?: boolean;
    monetaryLockTooltip?: string;
    actionHookLabel?: string;
    rejectionSummary?: string;
    canDuplicate?: boolean;
    canDelete?: boolean;
    direction: WorkflowLayoutDirection;
    editable: boolean;
    simState?: "none" | "hit" | "dim";
    simOrder?: number | null;
    runtimeState?: "none" | "done" | "active" | "rejected";
    hasError?: boolean;
    hasWarning?: boolean;
    issueTooltip?: string;
    onQuickAddAfter?: (nodeId: string) => void;
    onDuplicateNode?: (nodeId: string) => void;
    onDeleteNode?: (nodeId: string) => void;
}