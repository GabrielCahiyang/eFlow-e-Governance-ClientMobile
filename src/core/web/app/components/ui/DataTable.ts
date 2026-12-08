// Type declarations extracted from the web presentation module.
import type {EmptyIllustration} from './EmptyStateIllustration';

export interface Column<T> {
    key: string;
    header: string;
    render: (item: T) => React.ReactNode;
    sortable?: boolean;
    sortValue?: (item: T) => string | number;
    width?: string;
    minWidthPx?: number;
    defaultWidthPx?: number;
    maxWidthPx?: number;
    nowrap?: boolean;
    action?: boolean;
}
export interface DataTableViewState {
    search: string;
    sortKey: string | null;
    sortDir: 'asc' | 'desc';
}
interface DataTableProps<T> {
    data: T[];
    columns: Column<T>[];
    keyExtractor: (item: T) => string;
    onRowClick?: (item: T) => void;
    searchPlaceholder?: string;
    searchFilter?: (item: T, query: string) => boolean;
    loading?: boolean;
    renderLoadingCell?: (column: Column<T>) => React.ReactNode;
    emptyMessage?: string;
    emptyIcon?: React.ReactNode;
    emptyIllustration?: EmptyIllustration;
    toolbar?: React.ReactNode;
    totalRecords?: number;
    density?: "comfortable" | "compact";
    ariaLabel?: string;
    error?: string;
    onRetry?: () => void;
    viewState?: DataTableViewState;
    onViewStateChange?: (state: DataTableViewState) => void;
    resizable?: boolean;
    hideFooterCount?: boolean;
    footer?: React.ReactNode;
}