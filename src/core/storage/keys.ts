export const STORAGE_KEYS = {
  /** Not read any more: it held light or dark for each page apart. Do not reuse the name. */
  THEMES: 'karthik_playground_themes_v1',
  POMODORO_STATE: 'karthik_playground_pomodoro_v1',
  POMODORO_HISTORY: 'karthik_playground_pomo_history_v1',
  REMINDERS: 'karthik_playground_reminders_v1',
  REMINDERS_TRASH: 'karthik_playground_reminders_trash_v1',
  ALERTS_ENABLED: 'karthik_playground_alerts_enabled_v1',
  NOTIFIED_KEYS: 'karthik_playground_notified_v1',
  SNOOZED_ALERTS: 'karthik_playground_snoozed_v1',
  NOTES: 'karthik_playground_notes_v1',
  NOTES_TRASH: 'karthik_playground_notes_trash_v1',
  NOTES_SEED_VERSION: 'karthik_playground_seed10_v1',
  BRIEFING_CACHE: 'karthik_playground_briefing_cache_v3',
  AVATAR: 'karthik_playground_avatar_v1',
  ACCOUNT_SETTINGS: 'karthik_playground_settings_v1',
  EMAIL_REVIEW: 'karthik_playground_email_review_v1',
  SHARED_SEARCH_CACHE: 'karthik_playground_shared_search_v1',
  /** Statements somebody imported, and what was worked out from them. Never uploaded: see `CLOUD_EXCLUDED_KEYS`. */
  FINANCE: 'karthik_playground_finance_v1'
} as const;

/** The lists that have a Recycle Bin. Save these with `localStore.change`, never with `set`. */
export type ListKey = typeof STORAGE_KEYS.NOTES | typeof STORAGE_KEYS.REMINDERS;
export const BIN_OF: Readonly<Record<ListKey, string>> = {
  [STORAGE_KEYS.NOTES]: STORAGE_KEYS.NOTES_TRASH,
  [STORAGE_KEYS.REMINDERS]: STORAGE_KEYS.REMINDERS_TRASH
};
export const LIST_KEYS = Object.keys(BIN_OF) as ListKey[];

/** The colours of the last account used here, so the next start does not flash. */
export const LOOK_KEY = 'karthik_playground_look_v1';

/** Reminders on two pages side by side. It says nothing about anybody, so it stays with the device. */
export const SPLIT_KEY = 'workspace.reminders.split';
/** The calendar as weeks. Without it, it shows months. */
export const WEEKS_KEY = 'workspace.calendar.weeks';

export const DEJA_VU_DB = {
  NAME: 'karthik_pg_dejavu_v1',
  VERSION: 1,
  STORE: 'vectors',
  SCOPE_INDEX: 'by_scope'
} as const;

/** Codes our server made from this account's notes, kept so that each text is read only once. */
export const SEARCH_CODES_DB = {
  NAME: 'karthik_pg_search_codes_v1',
  VERSION: 1,
  STORE: 'codes',
  SCOPE_INDEX: 'by_scope'
} as const;

export const PERSONAL_MEMORY_DB = {
  NAME: 'karthik_pg_personal_memory_v1',
  VERSION: 1,
  STORE: 'feedback',
  SCOPE_INDEX: 'by_scope'
} as const;

export const E2EE_KEYRING_KEY = 'e2ee_keyring_v1';

export const PRIVATE_KEYS = new Set<string>([
  STORAGE_KEYS.NOTES, STORAGE_KEYS.NOTES_TRASH,
  STORAGE_KEYS.REMINDERS, STORAGE_KEYS.REMINDERS_TRASH,
  STORAGE_KEYS.EMAIL_REVIEW, STORAGE_KEYS.POMODORO_STATE, STORAGE_KEYS.POMODORO_HISTORY,
  STORAGE_KEYS.SHARED_SEARCH_CACHE,
  STORAGE_KEYS.FINANCE
]);
