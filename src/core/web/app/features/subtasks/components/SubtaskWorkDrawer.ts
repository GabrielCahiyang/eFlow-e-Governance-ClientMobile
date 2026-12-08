// Type declarations extracted from the web presentation module.
import type {WorkTreeController} from '../../nested-work';
import type {SubitemInspectorProps} from './SubitemInspector';

import type { Subtask } from '../../../services/subtaskService';
import type { Task } from '../../../services/taskService';
import type { TaskInspectorOrigin } from '../../task-inspector';
export type SubtaskWorkDrawerProps = {
    subtask: Subtask | null;
    parentTask?: Task;
    prerequisite?: Subtask | null;
    readOnly?: boolean;
    canManageDeadline?: boolean;
    currentReviewerId?: string;
    onClose: () => void;
    controller?: WorkTreeController;
    origin?: TaskInspectorOrigin;
    executionBlocked?: boolean;
    onChanged?: () => void;
    initialSection?: 'work' | 'activity' | 'review';
    presentation?: SubitemInspectorProps['presentation'];
};