export interface NoteItem {
  id: string;
  title: string;
  html: string;
  createdAt?: number;
  updatedAt: number;
  pinned?: boolean;
  // Owner-side links only. Current access always comes from the accepted library.
  shareIds?: string[];
}

export interface TrashedNoteItem extends NoteItem {
  deletedAt: number;
  purged?: boolean;
  purgedAt?: number;
}
