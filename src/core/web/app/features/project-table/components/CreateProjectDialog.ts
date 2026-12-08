// Type declarations extracted from the web presentation module.
import type {Project} from '../../projects';
import type {OfficeBudgetGateReason} from './OfficeBudgetRequiredModal';

import type { Organization, UserProfile } from '../../../types';
type BudgetGateState = {
    status: 'checking';
} | {
    status: 'ready';
} | {
    status: 'blocked';
    reason: OfficeBudgetGateReason;
} | {
    status: 'error';
    message: string;
};