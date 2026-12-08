// Type declarations extracted from the web presentation module.


export interface WorkflowActionBarProps {
    tokenId?: string | null;
    instanceId: string;
    mode: "decide" | "resubmit";
    canReturn?: boolean;
    canReject?: boolean;
    isRequester?: boolean;
    isAdmin?: boolean;
    onCompleted?: () => Promise<void> | void;
}