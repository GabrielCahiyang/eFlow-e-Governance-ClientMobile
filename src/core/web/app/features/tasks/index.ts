import { createElement } from "react";

export {subscribeToProgressUpdates,type ProgressUpdate} from '../../services/taskDiscussionService';

// Compatibility bridge: new consumers import task behavior from this feature.
export * from "./services/taskService";

export * from "./selectors";

export {
  calculateDeadlineWorkload,
  workingHoursBetween,
  workloadDeadline,
} from "./selectors/deadlineWorkload";

export type {
  DeadlineWorkload,
  WorkloadLevel,
} from "./selectors/deadlineWorkload";

export {
  deadlineInputParts,
  deadlineFromInputs,
  isValidCalendarDeadline,
} from "./selectors/deadlineInput";

export { withEmployeeDeadlineWorkload } from "./selectors/employeeDeadlineWorkload";
export type { MondayBoardProps } from "./components/board/model";

export {
  resolveTaskDetailCapabilities,
  resolveSubtaskManagementCapability,
} from "./components/taskDetailAccess";

export { getTaskStatusPresentation } from "./presentation/taskStatusPresentation";

export type {
  TaskStatusPresentation,
  TaskStatusPresentationState,
} from "./presentation/taskStatusPresentation";

export { runTaskMaintenance } from "./services/taskMaintenanceService";

export {
  createTaskTemplate,
  deleteTaskTemplate,
  fetchTaskTemplates,
  setTaskTemplateActive,
} from "./services/taskTemplateService";

export type {
  RecurrenceFrequency,
  RecurrenceRule,
  TaskTemplate,
  TaskTemplateInput,
} from "./types";

export { notifyTaskListeners } from "./services/taskRealtimeService";


export {rowToTask} from './services/taskMapper';


export { fetchTaskById } from "./services/taskRealtimeService";

export { pendingTaskDependencies, taskStartBlocker } from './selectors/dependencyReadiness';

export { getTaskSubmissionReadiness } from './selectors/submissionReadiness';

export { checkTaskExecution } from './services/taskExecutionAccess';

export { taskActivityDetails } from './selectors/taskActivityDetails';