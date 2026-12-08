// Type declarations extracted from the web presentation module.
import type {FormEvent} from "react";
import type {WorkflowNodeType} from "../types";
import type {HelperDemoSceneId} from "../engine/workflowHelperBrain";
import type {HelperReplyAction} from "../engine/workflowHelperBrain";
import type {WorkflowHelperContext} from "../engine/workflowHelperBrain";
import type {WorkflowHelperReply} from "../engine/workflowHelperBrain";

import type { WorkflowAdvisorFinding, WorkflowAdvisorQuickFix, } from "../engine/workflowFlowAdvisor";
export type HelperTabId = "audit" | "watch" | "ask";
export interface WorkflowStudioHelperProps {
    open: boolean;
    initialTab?: HelperTabId;
    context: WorkflowHelperContext;
    onClose: () => void;
    onFocusNode: (nodeId: string) => void;
    onApplyQuickFix: (fix: WorkflowAdvisorQuickFix) => void;
    onOpenSimulator: () => void;
    onCreateOrOpenDraft: () => void;
    onOpenAiBuilder?: () => void;
}
interface ChatEntry {
    id: string;
    question: string;
    reply: WorkflowHelperReply;
}
interface MiniFlowBlockProps {
    kind: WorkflowNodeType;
    title: string;
    rolePill?: string;
    secondaryPill?: string;
    secondaryIcon?: "sparkles" | "users";
    slaLabel?: string;
    thresholdLabel?: string;
    hookLabel?: string;
    subtitle?: string;
    selected?: boolean;
    simHit?: boolean;
    simOrder?: number;
    skipped?: boolean;
    dim?: boolean;
    dragging?: boolean;
    showTopHandle?: boolean;
    showBottomHandle?: boolean;
    compact?: boolean;
    statusTag?: string;
}