// Type declarations extracted from the web presentation module.
import type {ReactNode} from 'react';

export type InspectorPresentation = 'drawer' | 'page' | 'dialog';
export interface InspectorSurfaceProps {
    open: boolean;
    onClose: () => void;
    ariaLabel: string;
    ariaDescriptionId?: string;
    children: ReactNode;
    className?: string;
    layer?: number;
    preventClose?: boolean;
    returnFocus?: HTMLElement | null;
    onReturnFocus?: () => void;
    presentation?: InspectorPresentation;
}