export type GmailReviewStatus = 'idle' | 'scanning' | 'ready' | 'error';

export interface EmailReminderCandidate {
  id: string;
  title: string;
  date: string | null;
  time: string | null;
  tag: 'General' | 'Today' | 'Urgent';
  sourceSubject: string;
  reason: string;
}

export interface EmailReviewState {
  status: GmailReviewStatus;
  updatedAt: number;
  windowDays: number;
  scannedTotal: number;
  recentCount: number;
  filteredCount: number;
  items: EmailReminderCandidate[];
}

export const EMPTY_EMAIL_REVIEW_STATE: EmailReviewState = {
  status: 'idle',
  updatedAt: 0,
  windowDays: 7,
  scannedTotal: 0,
  recentCount: 0,
  filteredCount: 0,
  items: []
};
