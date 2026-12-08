import { createElement } from "react";

export {
  getTeamWorkloadBand,
  TEAM_WORKLOAD_ELEVATED_THRESHOLD,
  TEAM_WORKLOAD_HIGH_THRESHOLD,
} from "./constants";

export {
  analyzeWorkloadConcentration,
  buildSkillCoverage,
  buildTeamAttentionItems,
  buildTeamHealthSummary,
  buildTeamMemberMetrics,
  latestProgressByWorkItem,
  taskParticipantIds,
  type WorkloadConcentrationStatus,
  type WorkloadConcentrationSummary,
} from "./selectors/teamAnalyticsSelectors";

export type * from "./types";

export {
  fetchTeamWorkflowFacts,
  subscribeToTeamWorkflowFacts,
  warmTeamWorkflowFacts,
} from "./services/teamWorkflowFactsService";