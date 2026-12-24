/** The hint of an X for the eyes: only "Close" for "Close import dialog". What it closes is plain to see. */
export const closeHint = (label: string) => label.match(/^(Close|Dismiss)\b/)?.[0] ?? label;
