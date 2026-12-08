// Type declarations extracted from the web presentation module.
import type {WorkUpdate} from '../../work-state';
import type {SavedProposal} from '../services/subitemLeadReview';
import type {SavedProposalDecision} from '../services/subitemLeadReview';
import type {LeadReview} from '../services/subitemLeadReview';
import type {LeadSubmission} from '../services/subitemLeadReview';
import type {ReviewAttempt} from '../services/subitemLeadReview';
import type {ReviewKind} from '../services/subitemLeadReview';

type ReviewProps = {
    root: string;
    node?: string | null;
    actor: string;
    readOnly: boolean;
    pending: boolean;
    blocked?: string;
    completionBlocked?: string;
    reviewerName?: string;
    onChanged: () => Promise<void>;
    status?: string;
    initialBlocker?: string;
    currentProgress?: number | null;
};