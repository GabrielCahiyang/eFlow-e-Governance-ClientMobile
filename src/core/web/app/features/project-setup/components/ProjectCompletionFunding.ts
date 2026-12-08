// Type declarations extracted from the web presentation module.


export interface UnusedProjectFunding {
    unallocated: number;
    taskAllocations: {
        id: string;
        taskId?: string;
        task: string;
        source: string;
        fiscalYear?: number;
        available: number;
    }[];
    unallocatedSources?: {
        id: string;
        source: string;
        fiscalYear?: number;
        available: number;
    }[];
}