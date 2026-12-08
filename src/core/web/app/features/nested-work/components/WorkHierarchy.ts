// Type declarations extracted from the web presentation module.
import type {ReactNode} from 'react';

import type { WorkspaceAction, InlineCreateRequest } from '../../../components/ui/workspace';
import type { Task } from '../../tasks';
import type { NodeWorkAction, RootWorkAction, WorkHierarchyAction, WorkNode, WorkTreeController, WorkTreeSnapshot } from '../types';
import type { WorkHierarchyRow } from './WorkNodePresentation';
export interface WorkHierarchyProps {
    snapshot: WorkTreeSnapshot;
    readOnly: boolean;
    executionBlocked: boolean;
    authorityFresh: boolean;
    focusedNodeId?: string;
    collapsedIds: Set<string>;
    onCollapsedIdsChange: (next: Set<string>) => void;
    onOpenNode: (nodeId: string) => void;
    onRequestAction: (action: WorkHierarchyAction, nodeId?: string) => void;
    officeReviewAvailable?: boolean;
    /** Display descendants of this canonical parent using the complete snapshot. */
    branchParentId?: string;
    branchActions?: boolean;
    presentation?: 'standard' | 'project-table';
    heading?: ReactNode;
    hideCreateAction?: boolean;
    emptyState?: ReactNode;
    controller?: WorkTreeController;
    parentTask?: Task;
    parentTitle?: string;
    parentStartDate?: string;
    onCreateInline?: (title: string, request: InlineCreateRequest) => Promise<void>;
    onRenameNode?: (node: WorkNode, title: string) => Promise<void>;
}