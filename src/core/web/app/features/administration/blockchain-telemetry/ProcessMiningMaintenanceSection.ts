// Type declarations extracted from the web presentation module.
import type {FormEvent} from "react";

import type { ProcessMiningMaintenanceConfig, ProcessMiningMaintenanceData, ProcessMiningRunRow, } from "./types";
interface ConfigDraft {
    enabled: boolean;
    bottleneckMedianHours: string;
    bottleneckP90Hours: string;
    snapshotRetentionDays: string;
}