import { createElement } from "react";
export type { TaskInspectorOrigin } from "./hooks/useTaskInspector";

export { TASK_INSPECTOR_SECTIONS, resolveTaskInspectorSection } from './types';

export type { TaskInspectorSection } from './types';

export {fetchInspectorFiles,openInspectorFile,type InspectorFile} from './services/inspectorFileService';