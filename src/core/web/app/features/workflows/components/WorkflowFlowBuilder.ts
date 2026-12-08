// Type declarations extracted from the web presentation module.
import type {DragEvent} from "react";
import type {FormEvent} from "react";
import type {Connection} from "@xyflow/react";
import type {Edge} from "@xyflow/react";
import type {Node} from "@xyflow/react";
import type {NodeChange} from "@xyflow/react";
import type {ReactFlowInstance} from "@xyflow/react";
import type {Viewport} from "@xyflow/react";
import type {CustomRoleModalProps} from "../../permissions";
import type {RolePermissionRow} from "../../permissions";
import type {MonetaryConditionOp} from "../engine/graphValidator";
import type {WorkflowConnectionCheckResult} from "../engine/graphValidator";
import type {WorkflowAdvisorQuickFix} from "../engine/workflowFlowAdvisor";
import type {GraphValidationIssue} from "../types";
import type {WorkflowApprovalPolicy} from "../types";
import type {WorkflowBlueprint} from "../types";
import type {WorkflowBudgetMonetaryLockStatus} from "../types";
import type {WorkflowEdgeRecord} from "../types";
import type {WorkflowEdgeType} from "../types";
import type {WorkflowLayoutDirection} from "../types";
import type {WorkflowNodeRecord} from "../types";
import type {WorkflowNodeType} from "../types";
import type {WorkflowPublishLockStatus} from "../types";
import type {WorkflowSodEscalationMode} from "../types";
import type {WorkflowStaffMember} from "../types";
import type {WorkflowVersionSummary} from "../types";
import type {WorkflowCanvasNodeData} from "./WorkflowCanvasNodes";
import type {WorkflowNodeRect} from "./WorkflowStepEdge";
import type {WorkflowTransitionEdgeData} from "./WorkflowStepEdge";
import type {HelperTabId} from "./WorkflowStudioHelper";

interface GraphSnapshot {
    nodes: WorkflowNodeRecord[];
    edges: WorkflowEdgeRecord[];
    direction: WorkflowLayoutDirection;
}