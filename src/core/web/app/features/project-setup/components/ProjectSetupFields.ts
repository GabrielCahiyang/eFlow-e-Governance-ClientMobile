// Type declarations extracted from the web presentation module.
import type {MemberWorkloadSummary} from '../../workload';
import type {OverloadOverrideState} from '../../workload';
import type {WorkloadThresholds} from '../../workload';

import type { UserProfile } from '../../../types';
export interface SetupDraft {
    title: string;
    description: string;
    scope: string;
    lead: string;
    start: string;
    end: string;
    noFunding: boolean;
}
export interface SetupFieldErrors {
    lead?: string;
    title?: string;
    description?: string;
    scope?: string;
    start?: string;
    end?: string;
}