// Type declarations extracted from the web presentation module.


export interface ActionBlockerStopButtonProps {
    actionLabel: string;
    count: number;
    onClick: () => void;
    compact?: boolean;
    size?: "sm" | "md";
    className?: string;
}