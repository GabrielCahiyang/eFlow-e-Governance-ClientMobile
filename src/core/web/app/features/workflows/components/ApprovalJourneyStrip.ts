// Type declarations extracted from the web presentation module.


import type { WorkflowActiveEntityState, WorkflowApprovalJourney, WorkflowFinancialSettlementSummary, } from "../types";
export interface ApprovalJourneyStripProps {
    entityType: string;
    entityId: string;
    entityTitle?: string;
    /** Optional pre-fetched journey (avoids duplicate fetches if parent already holds it). */
    journey?: WorkflowApprovalJourney | null;
    /** Optional financial clearance summary — ONLY shown when hasFinancialActivity is true. */
    financialSettlement?: WorkflowFinancialSettlementSummary | null;
    /** Optional compact styling when embedded inside a tight card or header. */
    compact?: boolean;
    /** Optional callback when journey state updates. */
    onJourneyLoaded?: (journey: WorkflowApprovalJourney | null) => void;
}