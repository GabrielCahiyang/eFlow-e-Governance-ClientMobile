// Type declarations extracted from the web presentation module.


export interface TaskCard {
    id: string;
    priority: "urgent" | "review" | "info";
    type: "Floor Vote" | "Committee Action" | "Reading Material";
    title: string;
    subtitle: string;
    timeInfo?: string;
}
export interface DocNote {
    id: string;
    text: string;
    timestamp: string;
}