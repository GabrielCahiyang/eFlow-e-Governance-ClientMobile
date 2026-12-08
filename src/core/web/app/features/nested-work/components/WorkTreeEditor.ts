// Type declarations extracted from the web presentation module.
import type {TaskFundingContext} from '../../budget';

import type { WorkImpact, WorkRequest, WorkTreeSnapshot } from '../types';
import type { WorkEdit } from '../types/editor';
export type { WorkEdit } from '../types/editor';
interface WorkTreeEditorProps {
    data: WorkTreeSnapshot;
    edit: WorkEdit;
    save: (request: WorkRequest) => Promise<WorkTreeSnapshot>;
    onDone: () => void | Promise<void>;
    onCancel: () => void;
    reload?: () => Promise<void>;
    readOnly?: boolean;
    refreshPending?: boolean;
}