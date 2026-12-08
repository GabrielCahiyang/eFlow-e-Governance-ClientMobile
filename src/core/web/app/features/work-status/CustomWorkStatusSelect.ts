// Type declarations extracted from the web presentation module.


export interface WorkStatusTarget {
    taskId: string;
    subtaskId?: string;
    customId?: string | null;
    onChanged?: () => void | Promise<void>;
}