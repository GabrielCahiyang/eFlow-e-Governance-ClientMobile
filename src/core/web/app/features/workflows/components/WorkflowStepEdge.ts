// Type declarations extracted from the web presentation module.
import type {Edge} from "@xyflow/react";
import type {EdgeProps} from "@xyflow/react";

import type { WorkflowEdgeType, WorkflowLayoutDirection, WorkflowNodeType, } from "../types";
export interface WorkflowNodeRect {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
}
export interface WorkflowTransitionEdgeData extends Record<string, unknown> {
    edgeType: WorkflowEdgeType;
    label: string;
    editable: boolean;
    allowAmountCheck?: boolean;
    direction?: WorkflowLayoutDirection;
    returnCorridorX?: number;
    returnCorridorY?: number;
    returnLaneIndex?: number;
    siblingIndex?: number;
    siblingTotal?: number;
    nodeRects?: WorkflowNodeRect[];
    simHit?: boolean;
    simDim?: boolean;
    hasError?: boolean;
    onSelectEdge?: (edgeId: string) => void;
    onInsertOnEdge?: (edgeId: string, nodeType: WorkflowNodeType) => void;
    onDeleteEdge?: (edgeId: string) => void;
}