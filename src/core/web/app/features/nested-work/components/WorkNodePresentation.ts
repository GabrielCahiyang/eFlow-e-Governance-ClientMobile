// Type declarations extracted from the web presentation module.


import type { CSSProperties } from 'react';
import type { WorkspaceAction } from '../../../components/ui/workspace/ActionMenu';
import type { WorkDisplayRow } from '../selectors/displayTree';
import type { WorkNode, WorkPerson } from '../types';
export interface WorkHierarchyRow {
    node: WorkNode;
    display: WorkDisplayRow;
    actions: WorkspaceAction[];
}
export interface WorkTreeRowsProps {
    rows: WorkHierarchyRow[];
    people: readonly WorkPerson[];
    collapsedIds: ReadonlySet<string>;
    focusedNodeId?: string;
    onToggle: (nodeId: string) => void;
    onOpenNode: (nodeId: string) => void;
}
export interface WorkNodeTitleInlineProps {
    canEdit: boolean;
    revision: number;
    onSaveTitle: (node: WorkNode, title: string) => Promise<void>;
}