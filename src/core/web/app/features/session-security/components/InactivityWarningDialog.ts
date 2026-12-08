// Type declarations extracted from the web presentation module.


export interface InactivityWarningDialogProps {
    remainingMs: number;
    warningLeadMs?: number;
    timeoutMinutes?: number;
    signingOut?: boolean;
    onStaySignedIn: () => void;
    onSignOut: () => void;
}