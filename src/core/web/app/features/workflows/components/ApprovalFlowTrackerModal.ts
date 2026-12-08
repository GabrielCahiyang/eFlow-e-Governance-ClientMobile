// Type declarations extracted from the web presentation module.


import type { WorkflowApprovalJourney, WorkflowApprovalJourneyLog, WorkflowApprovalJourneyStage, WorkflowFinancialSettlementSummary, } from "../types";
export interface ApprovalFlowTrackerModalProps {
    isOpen: boolean;
    onClose: () => void;
    entityType: string;
    entityId: string;
    entityTitle?: string;
    /** Optional already-loaded journey to render instantaneously while refreshing. */
    initialJourney?: WorkflowApprovalJourney | null;
    /** Optional financial settlement summary — rendered ONLY when hasFinancialActivity is true. */
    financialSettlement?: WorkflowFinancialSettlementSummary | null;
}