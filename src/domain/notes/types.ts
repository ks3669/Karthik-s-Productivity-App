export interface NoteItem {
  id: string;
  title: string;
  html: string;
  createdAt?: number;
  updatedAt: number;
  pinned?: boolean;
}

export interface TrashedNoteItem extends NoteItem {
  deletedAt: number;
  purged?: boolean;
  purgedAt?: number;
}
