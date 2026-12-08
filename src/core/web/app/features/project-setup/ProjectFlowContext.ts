// Type declarations extracted from the web presentation module.
import type {ReactNode} from 'react';

import type { ProjectFlow } from './types';
export interface ProjectFlowState {
    data?: ProjectFlow;
    error: string;
    loading?: boolean;
    denied?: boolean;
    reload: () => Promise<void>;
}