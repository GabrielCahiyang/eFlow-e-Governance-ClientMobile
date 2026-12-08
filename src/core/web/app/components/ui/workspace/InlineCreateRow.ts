// Type declarations extracted from the web presentation module.
import type {ReactNode} from 'react';

export interface InlineCreateRequest {
    id: string;
    verifyFirst: boolean;
}
export class InlineCreateRejected extends Error {
}
type InlineCreateRowProps = {
    label: string;
    maxLength: number;
    autoFocus?: boolean;
    disabled?: boolean;
    onCreated?: () => Promise<void>;
    onBusyChange?: (busy: boolean) => void;
    extraFields?: (busy: boolean) => ReactNode;
    recoveryKey?: string;
} & ({
    itemName: 'task';
    saveOnLeave?: boolean;
    onCreate: (title: string, request: InlineCreateRequest) => Promise<unknown>;
} | {
    itemName: 'subitem';
    saveOnLeave: true;
    onCreate: (title: string, request: InlineCreateRequest) => Promise<unknown>;
} | {
    itemName: 'subitem';
    saveOnLeave?: false;
    onCreate: (title: string) => Promise<unknown>;
    recoveryKey?: never;
});