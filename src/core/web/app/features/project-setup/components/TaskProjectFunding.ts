// Type declarations extracted from the web presentation module.
import type {MutableRefObject} from 'react';

export interface TaskFundingActionState {
    label: string;
    pending: boolean;
    disabled?: boolean;
    disabledReason?: string;
    blockers?: string[];
}
type TaskAccountOption = ReturnType<typeof availableTaskAccounts>[number];