// Type declarations extracted from the web presentation module.
import type {WorkTreeController} from '../../nested-work';

import type { Task } from '../../tasks';
export type SubitemActionSection = 'evidence' | 'funding' | 'files';
export interface SubitemActionModalProps {
    rootTask: Task;
    itemId: string;
    section: SubitemActionSection;
    controller?: WorkTreeController;
    readOnly?: boolean;
    executionBlocked?: boolean;
    onClose: () => void;
    onChanged?: () => void;
}