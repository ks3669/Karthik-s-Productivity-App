import type { DejaVuMatch } from './similarity';
import MiniSearch, { type SearchResult } from 'minisearch';
import type { ReminderItem } from '../../domain/reminders/types';
import { formatScheduleSummary } from '../../domain/reminders/schedule';
import { chooseCopy, type SearchNote } from './noteCopies';

const SEARCH_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'they', 'will', 'when',
  'have', 'has', 'had', 'were', 'was', 'are', 'been', 'being', 'what', 'which',
  'where', 'while', 'about', 'into', 'over', 'after', 'before', 'between', 'through',
  'during', 'under', 'above', 'some', 'such', 'other', 'more', 'most', 'only', 'also',
  'very', 'just', 'like', 'even', 'back', 'there', 'their', 'them', 'then', 'than',
  'these', 'those', 'could', 'would', 'should', 'might', 'must', 'make', 'made',
  'take', 'took', 'come', 'came', 'work', 'well', 'good', 'great', 'many', 'much',
  'note', 'notes', 'using', 'used', 'both', 'each', 'rather', 'instead', 'across',
  'within', 'without', 'around', 'every', 'still', 'often', 'helps', 'keep', 'keeps'
]);

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

export function extractNotePlainSections(html: string): {
  headingsText: string;
  bodyText: string;
} {
  if (!html || !html.trim()) {
    return { headingsText: '', bodyText: '' };
  }

  const headings: string[] = [];
  const headingRegex = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
  let match: RegExpExecArray | null;
  while ((match = headingRegex.exec(html)) !== null) {
    const clean = decodeEntities((match[1] ?? '').replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (clean) headings.push(clean);
  }

  const bodyText = decodeEntities(
    html
      .replace(/<\/(p|div|li|h1|h2|h3|ol|ul)>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();

  return {
    headingsText: headings.join(' '),
    bodyText
  };
}

/** The text of a note with one line for each paragraph, list item or heading. */
export function extractNoteLines(html: string): string {
  return decodeEntities(
    (html || '')
      .replace(/\s+/g, ' ')
      .replace(/<\/(?:p|div|li|h[1-6]|ol|ul|tr|pre|blockquote)>|<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n[ \n]*/g, '\n')
    .trim();
}

export function formatDateMmDdYyyy(timestamp: number): string {
  const dt = new Date(timestamp);
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  const yyyy = dt.getFullYear();
  return `${mm}/${dd}/${yyyy}`;
}

export interface TextHighlightPart {
  text: string;
  matched: boolean;
}

/**
 * Splits a text snippet into plain vs matched spans so UI components can
 * safely highlight terms without `dangerouslySetInnerHTML`.
 */
export function splitTextByMatchedTerms(
  text: string,
  terms: string[]
): TextHighlightPart[] {
  const cleanTerms = Array.from(
    new Set(
      terms
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  if (!text || cleanTerms.length === 0) {
    return [{ text, matched: false }];
  }

  const escaped = cleanTerms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // Highlight whole tokens or prefix matches starting on word boundaries.
  const regex = new RegExp(`(\\b(?:${escaped.join('|')})[\\w'-]*)`, 'gi');
  const parts: TextHighlightPart[] = [];
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = regex.exec(text)) !== null) {
    if (m.index > lastIdx) {
      parts.push({ text: text.slice(lastIdx, m.index), matched: false });
    }
    parts.push({ text: m[0], matched: true });
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < text.length) {
    parts.push({ text: text.slice(lastIdx), matched: false });
  }

  return parts.length > 0 ? parts : [{ text, matched: false }];
}

export function buildMatchedExcerpt(
  bodyText: string,
  terms: string[],
  maxLength = 155
): string {
  const clean = bodyText.replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  const lower = clean.toLowerCase();
  let bestPos = -1;
  for (const term of terms) {
    const idx = lower.indexOf(term.toLowerCase());
    if (idx !== -1 && (bestPos === -1 || idx < bestPos)) {
      bestPos = idx;
    }
  }

  if (bestPos === -1 || clean.length <= maxLength) {
    return clean.length <= maxLength ? clean : `${clean.slice(0, maxLength).replace(/\s+\S*$/, '')}…`;
  }

  const lead = Math.max(0, bestPos - 48);
  const start = lead > 0 ? clean.indexOf(' ', lead) + 1 || lead : 0;
  const rawSlice = clean.slice(start, start + maxLength);
  const trimmed =
    start + maxLength < clean.length ? rawSlice.replace(/\s+\S*$/, '').trim() : rawSlice.trim();
  return `${start > 0 ? '…' : ''}${trimmed}${start + maxLength < clean.length ? '…' : ''}`;
}

/**
 * Extracts meaningful topic terms from live editor text, weighting words near
 * the end (what the user is currently typing) first.
 */
export function extractLiveSearchTerms(title: string, bodyText: string, maxTerms = 10): string[] {
  const combinedRecentFirst = `${title} ${bodyText.slice(-360)} ${bodyText}`;
  const tokens = combinedRecentFirst
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 4 && !SEARCH_STOPWORDS.has(tok) && !/^\d+$/.test(tok));

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const tok of tokens) {
    if (!seen.has(tok)) {
      seen.add(tok);
      unique.push(tok);
      if (unique.length >= maxTerms) break;
    }
  }
  return unique;
}

interface IndexedNoteDoc {
  id: string;
  title: string;
  headings: string;
  body: string;
  people: string;
  createdAt: number;
}

/** How well the searched words were found. No flag means all of them, in a spelling further off. */
export interface WordFit {
  /** The searched words appear as typed, not just in a near spelling. */
  exact?: boolean;
  /** Every word appears as typed or one slip away, so this was probably a typing mistake. */
  typo?: boolean;
  /** Only some of the searched words were found. */
  partial?: boolean;
  /** Some were found where the model never looks: a sub-task, a linked note's title, a person's name, someone else's note. */
  unread?: boolean;
}

const fitOf = ({ exact, typo, partial, unread }: WordFit): WordFit => ({ exact, typo, partial, unread });

/**
 * One slip is a letter left out, added, wrong or swapped with its neighbour. Short words
 * and first letters are not forgiven: "bank" is rarely a mistake for "tank".
 */
export function isOneSlipAway(typed: string, word: string): boolean {
  if (typed.length < 4 || typed[0] !== word[0]) return false;
  let start = 1;
  while (start < typed.length && typed[start] === word[start]) start++;
  let typedEnd = typed.length;
  let wordEnd = word.length;
  while (typedEnd > start && wordEnd > start && typed[typedEnd - 1] === word[wordEnd - 1]) {
    typedEnd--;
    wordEnd--;
  }
  const was = typed.slice(start, typedEnd);
  const meant = word.slice(start, wordEnd);
  return (was.length < 2 && meant.length < 2) || (meant.length === 2 && was === meant.charAt(1) + meant.charAt(0));
}

function wordFit(result: SearchResult, partial: boolean, unreadFields: string[]): WordFit {
  if (partial) {
    return { partial, unread: Object.values(result.match).some((fields) => fields.some((f) => unreadFields.includes(f))) };
  }
  return {
    typo: result.queryTerms.every((typed) =>
      result.terms.some((word) => word.startsWith(typed) || isOneSlipAway(typed, word)))
  };
}

export interface NoteSearchHit extends WordFit {
  id: string;
  score: number;
  matchedTerms: string[];
  excerpt: string;
}

export interface RelatedNoteHit {
  id: string;
  title: string;
  createdAt: number;
  createdAtLabel: string;
  score: number;
  matchedTerms: string[];
  excerpt: string;
}

export interface NotesSearchIndex {
  search: (query: string) => NoteSearchHit[];
  findRelated: (
    activeNoteId: string,
    draftTitle: string,
    draftBodyText: string,
    limit?: number
  ) => RelatedNoteHit[];
}

export function createNotesSearchIndex(notes: SearchNote[]): NotesSearchIndex {
  const mini = new MiniSearch<IndexedNoteDoc>({
    fields: ['title', 'headings', 'body', 'people'],
    storeFields: ['id', 'title', 'createdAt', 'body'],
    searchOptions: {
      boost: { title: 3.5, headings: 2.2, body: 1 },
      prefix: true,
      fuzzy: 0.22
    }
  });

  const seenIds = new Set<string>();
  const docs: (IndexedNoteDoc & { haystack: string; titleLower: string })[] = [];
  for (const note of notes) {
    if (!note || typeof note.id !== 'string' || !note.id || seenIds.has(note.id)) continue;
    seenIds.add(note.id);
    const { headingsText, bodyText } = extractNotePlainSections(note.html);
    const title = typeof note.title === 'string' ? note.title : '';
    docs.push({
      id: note.id,
      title,
      headings: headingsText,
      body: bodyText,
      people: note.people ?? '',
      createdAt: note.createdAt ?? note.updatedAt,
      titleLower: title.toLowerCase(),
      haystack: `${title} ${headingsText} ${bodyText} ${note.people ?? ''}`.toLowerCase()
    });
  }

  try {
    mini.addAll(docs);
  } catch {
    // Substring matching below still works cleanly if MiniSearch encounters malformed data.
  }

  const search = (query: string): NoteSearchHit[] => {
    const q = query.trim();
    if (!q) return [];

    const qLower = q.toLowerCase();
    const queryWords = qLower.split(/\s+/).filter(Boolean);
    const hitMap = new Map<string, WordFit & {
      id: string; score: number; matchedTerms: string[]; body: string;
    }>();

    // Exact & mid-word substring matching (handles 1-char queries, punctuation, hyphens, partial words)
    for (const doc of docs) {
      const fullMatch = doc.haystack.includes(qLower);
      const allWordsMatch = queryWords.length > 0 && queryWords.every((w) => doc.haystack.includes(w));
      if (fullMatch || allWordsMatch) {
        hitMap.set(doc.id, {
          id: doc.id,
          score: fullMatch && doc.titleLower.includes(qLower) ? 10 : 5,
          matchedTerms: queryWords,
          body: doc.body,
          exact: true
        });
      }
    }

    // Add MiniSearch fuzzy/prefix matches for typo tolerance
    if (q.length >= 2) {
      try {
        let results = mini.search(q, { combineWith: 'AND', prefix: true, fuzzy: 0.22 });
        const partial = results.length === 0;
        if (partial) {
          results = mini.search(q, { combineWith: 'OR', prefix: true, fuzzy: 0.22 });
        }
        for (const res of results) {
          const id = String(res.id);
          const body = String(res.body || '');
          const terms = Array.from(new Set([...(res.terms || []), ...queryWords]));
          const prev = hitMap.get(id);
          if (prev) {
            prev.score = Math.max(prev.score, res.score + 4);
            prev.matchedTerms = Array.from(new Set([...prev.matchedTerms, ...terms]));
          } else {
            hitMap.set(id, { id, score: res.score, matchedTerms: terms, body, ...wordFit(res, partial, ['people']) });
          }
        }
      } catch {
        // Substring results remain intact.
      }
    }

    return Array.from(hitMap.values())
      .sort((a, b) => b.score - a.score)
      .map((hit) => ({
        id: hit.id,
        score: hit.score,
        ...fitOf(hit),
        matchedTerms: hit.matchedTerms,
        excerpt: buildMatchedExcerpt(hit.body, hit.matchedTerms, 150)
      }));
  };

  const findRelated = (
    activeNoteId: string,
    draftTitle: string,
    draftBodyText: string,
    limit = 3
  ): RelatedNoteHit[] => {
    const liveTerms = extractLiveSearchTerms(draftTitle, draftBodyText, 12);
    if (liveTerms.length === 0) return [];

    const query = liveTerms.join(' ');
    const results = mini.search(query, {
      combineWith: 'OR',
      prefix: true,
      fuzzy: 0.16,
      filter: (res) => String(res.id) !== activeNoteId
    });

    const hits: RelatedNoteHit[] = [];
    for (const res of results) {
      const matchedTerms = Array.from(new Set(res.terms || [])).filter(
        (t) => t.length >= 4 && !SEARCH_STOPWORDS.has(t.toLowerCase())
      );
      if (matchedTerms.length === 0) continue;
      // Require either 2+ distinct topic overlaps or one strong high-score match (e.g. title/rare keyword).
      if (matchedTerms.length === 1 && res.score < 2.2) continue;

      const createdAt = Number(res.createdAt) || Date.now();
      const body = String(res.body || '');
      hits.push({
        id: String(res.id),
        title: String(res.title || '').trim() || 'Untitled Note',
        createdAt,
        createdAtLabel: formatDateMmDdYyyy(createdAt),
        score: res.score,
        matchedTerms: matchedTerms.slice(0, 6),
        excerpt: buildMatchedExcerpt(body, matchedTerms, 130)
      });

      if (hits.length >= limit) break;
    }

    return hits;
  };

  return { search, findRelated };
}

interface IndexedReminderDoc {
  id: string;
  title: string;
  subText: string;
  tag: string;
  scheduleText: string;
  noteTitle: string;
  haystack: string;
}

export interface ReminderSearchHit extends WordFit {
  id: string;
  score: number;
  matchedTerms: string[];
}

export interface RemindersSearchIndex {
  searchIds: (query: string) => Set<string> | null;
  search: (query: string) => ReminderSearchHit[];
}

export function createRemindersSearchIndex(reminders: ReminderItem[]): RemindersSearchIndex {
  const mini = new MiniSearch<IndexedReminderDoc>({
    fields: ['title', 'subText', 'tag', 'scheduleText', 'noteTitle'],
    storeFields: ['id'],
    searchOptions: {
      boost: { title: 3.5, subText: 2.0, tag: 1.5, noteTitle: 1.2, scheduleText: 1.0 },
      prefix: true,
      fuzzy: 0.22
    }
  });

  const seenIds = new Set<string>();
  const docs: IndexedReminderDoc[] = [];
  for (const r of reminders) {
    if (!r || typeof r.id !== 'string' || !r.id || seenIds.has(r.id)) continue;
    seenIds.add(r.id);
    const title = typeof r.title === 'string' ? r.title : '';
    const subText = Array.isArray(r.subReminders)
      ? r.subReminders.map((s) => (typeof s?.title === 'string' ? s.title : '')).join(' ')
      : '';
    const tag = typeof r.tag === 'string' ? r.tag : '';
    const scheduleText = formatScheduleSummary(r.schedule);
    const noteTitle = typeof r.sourceNoteTitle === 'string' ? r.sourceNoteTitle : '';
    docs.push({
      id: r.id,
      title,
      subText,
      tag,
      scheduleText,
      noteTitle,
      haystack: `${title} ${subText} ${tag} ${scheduleText} ${noteTitle}`.toLowerCase()
    });
  }

  try {
    mini.addAll(docs);
  } catch {
    // Substring matching below still works cleanly if MiniSearch encounters malformed data.
  }

  const search = (query: string): ReminderSearchHit[] => {
    const q = query.trim();
    if (!q) return [];

    const qLower = q.toLowerCase();
    const queryWords = qLower.split(/\s+/).filter(Boolean);
    const hitMap = new Map<string, ReminderSearchHit>();

    // Exact & mid-word substring matching (handles 1-char queries, punctuation, partial substrings)
    for (const doc of docs) {
      const fullMatch = doc.haystack.includes(qLower);
      const allWordsMatch = queryWords.length > 0 && queryWords.every((w) => doc.haystack.includes(w));
      if (fullMatch || allWordsMatch) {
        hitMap.set(doc.id, {
          id: doc.id,
          score: fullMatch && doc.title.toLowerCase().includes(qLower) ? 10 : 5,
          matchedTerms: queryWords,
          exact: true
        });
      }
    }

    // Add MiniSearch fuzzy/prefix matches for typo tolerance
    if (q.length >= 2) {
      try {
        let results = mini.search(q, { combineWith: 'AND', prefix: true, fuzzy: 0.22 });
        const partial = results.length === 0;
        if (partial) {
          results = mini.search(q, { combineWith: 'OR', prefix: true, fuzzy: 0.22 });
        }
        for (const r of results) {
          const id = String(r.id);
          const terms = Array.from(new Set([...(r.terms || []), ...queryWords]));
          const prev = hitMap.get(id);
          if (prev) {
            prev.score = Math.max(prev.score, r.score + 4);
            prev.matchedTerms = Array.from(new Set([...prev.matchedTerms, ...terms]));
          } else {
            hitMap.set(id, { id, score: r.score, matchedTerms: terms, ...wordFit(r, partial, ['subText', 'noteTitle']) });
          }
        }
      } catch {
        // Substring results remain intact.
      }
    }

    return Array.from(hitMap.values()).sort((a, b) => b.score - a.score);
  };

  const searchIds = (query: string): Set<string> | null => {
    if (!query.trim()) return null;
    return new Set(search(query).map((r) => r.id));
  };

  return { searchIds, search };
}

export interface UniversalNoteHit extends WordFit {
  related?: boolean;
  shared?: boolean;
  sharedPeer?: string;
  /** How many people have a copy, when this is a note you shared. */
  copies?: number;
  /** Found only in the owner's private original, not in the shared copy. */
  privateOriginal?: boolean;
  id: string;
  title: string;
  excerpt: string;
  matchedTerms: string[];
  updatedAt: number;
  score: number;
}

export interface UniversalReminderHit extends WordFit {
  related?: boolean;
  id: string;
  title: string;
  tag: ReminderItem['tag'];
  completed: boolean;
  scheduleLabel: string;
  subMatch?: string;
  matchedTerms: string[];
  score: number;
}

function findReminderSecondaryMatch(rem: ReminderItem, terms: string[]): string | undefined {
  if (terms.length === 0) return undefined;
  const titleLower = (rem.title || '').toLowerCase();
  const titleCoversAll = terms.every((t) => titleLower.includes(t.toLowerCase()));

  if (Array.isArray(rem.subReminders)) {
    for (const sub of rem.subReminders) {
      if (!sub || typeof sub.title !== 'string') continue;
      const subLower = sub.title.toLowerCase();
      if (terms.some((t) => subLower.includes(t.toLowerCase()))) {
        return `Sub-task: ${sub.title}`;
      }
    }
  }

  if (!titleCoversAll && typeof rem.sourceNoteTitle === 'string' && rem.sourceNoteTitle.trim()) {
    const noteLower = rem.sourceNoteTitle.toLowerCase();
    if (terms.some((t) => noteLower.includes(t.toLowerCase()))) {
      return `From note: ${rem.sourceNoteTitle.trim()}`;
    }
  }
  return undefined;
}

/**
 * Puts one group of results in order once the model has found items by meaning.
 * Items with every searched word, as typed or one slip away, stay on top, so a late
 * answer never moves them. Closeness in meaning comes next, because sharing a few
 * words with a long search says little. An item that shares only some words is left
 * out if the model read it (`readAll`) and still did not find it close.
 */
function orderByMeaning<H extends WordFit & { id: string; score: number; completed?: boolean }>(
  words: H[], related: H[], limit: number, readAll: boolean, keyOf = (id: string) => id
): H[] {
  const sure = [...words.filter((hit) => hit.exact), ...words.filter((hit) => hit.typo)];
  const shown = new Set(sure.map((hit) => keyOf(hit.id)));
  // Finished reminders come after open ones, as in word search.
  const close = related.filter((hit) => !shown.has(keyOf(hit.id)))
    .sort((a, b) => Number(!!a.completed) - Number(!!b.completed) || b.score - a.score);
  close.forEach((hit) => shown.add(keyOf(hit.id)));
  const rest = words.filter((hit) => !shown.has(keyOf(hit.id)));
  return [
    ...sure,
    ...close,
    ...rest.filter((hit) => !hit.partial),
    ...rest.filter((hit) => hit.partial && (hit.unread || !readAll))
    // Word results can fill the group. One related result still fits underneath.
  ].slice(0, Math.max(limit, sure.length + 1));
}

/**
 * Pure $0 local universal search across both Notes and Reminders for the Home bar
 * and Command Palette, reusing the existing MiniSearch indexes cleanly.
 */
export function createWorkspaceSearch(notes: SearchNote[], reminders: ReminderItem[]) {
  const noteById = new Map(notes.map((n) => [n.id, n]));
  // Each private original with the shared copies made from it.
  const copiesOf = new Map<string, SearchNote[]>();
  for (const note of notes) {
    if (!note.copyOf || !noteById.has(note.copyOf)) continue;
    copiesOf.set(note.copyOf, [...(copiesOf.get(note.copyOf) ?? []), note]);
  }
  const groupOf = (note: SearchNote) =>
    copiesOf.has(note.id) ? note.id : note.copyOf && copiesOf.has(note.copyOf) ? note.copyOf : undefined;

  // One result per note: a private original and its shared copies are the same
  // note to the person searching, so the best placed one stands for them all.
  function oneCardPerNote<H extends { id: string; exact?: boolean }>(hits: H[]) {
    const byId = new Map(hits.map((hit) => [hit.id, hit]));
    const done = new Set<string>();
    const cards: { note: SearchNote; hit: H; copies?: number; privateOriginal?: boolean }[] = [];
    for (const hit of hits) {
      const note = noteById.get(hit.id);
      if (!note) continue;
      const group = groupOf(note);
      if (!group) {
        cards.push({ note, hit, ...((note.sharedWith ?? 1) > 1 ? { copies: note.sharedWith } : {}) });
        continue;
      }
      if (done.has(group)) continue;
      done.add(group);
      const copies = copiesOf.get(group)!;
      const choice = chooseCopy(byId.get(group), copies.map((copy) =>
        ({ id: copy.id, hit: byId.get(copy.id), read: !!copy.html })));
      if (!choice) continue;
      cards.push({
        note: noteById.get(choice.copyId ?? group)!, hit: choice.hit, copies: copies.reduce((total, copy) => total + (copy.sharedWith ?? 1), 0),
        ...(choice.copyId ? {} : { privateOriginal: true })
      });
    }
    return cards;
  }
  const reminderById = new Map(reminders.map((r) => [r.id, r]));
  const noteIndex = createNotesSearchIndex(notes);
  const reminderIndex = createRemindersSearchIndex(reminders);

  const search = (query: string, limitPerGroup = 6): {
    notes: UniversalNoteHit[];
    reminders: UniversalReminderHit[];
  } => {
    const q = query.trim();
    if (!q) return { notes: [], reminders: [] };

    // Group before applying the limit, so copies never use up other notes' places.
    const noteHits = oneCardPerNote(noteIndex.search(q))
      .slice(0, limitPerGroup)
      .map(({ note, hit, copies, privateOriginal }): UniversalNoteHit => ({
        id: note.id,
        title: note.title.trim() || 'Untitled Note',
        excerpt: hit.excerpt,
        matchedTerms: hit.matchedTerms,
        updatedAt: note.updatedAt,
        score: hit.score,
        ...fitOf(hit),
        copies,
        privateOriginal
      }));

    const reminderHits = reminderIndex
      .search(q)
      .map((hit): UniversalReminderHit | null => {
        const rem = reminderById.get(hit.id);
        if (!rem) return null;
        return {
          id: rem.id,
          title: rem.title,
          tag: rem.tag,
          completed: rem.completed,
          scheduleLabel: formatScheduleSummary(rem.schedule),
          subMatch: findReminderSecondaryMatch(rem, hit.matchedTerms),
          matchedTerms: hit.matchedTerms,
          score: hit.score,
          ...fitOf(hit)
        };
      })
      .filter((v): v is UniversalReminderHit => Boolean(v))
      .sort((a, b) => Number(a.completed) - Number(b.completed) || b.score - a.score)
      .slice(0, limitPerGroup);

    return { notes: noteHits, reminders: reminderHits };
  };

  // Adds what the model found by meaning. `readAll` says that it has read every note and reminder.
  function enrich(hits: ReturnType<typeof search>, matches: DejaVuMatch[], limit: number, readAll = false) {
    // Any version of a shared note stands for the whole note.
    const noteKey = (id: string) => {
      const note = noteById.get(id);
      return (note && groupOf(note)) ?? id;
    };
    const noteMatches = matches.filter(({ kind }) => kind === 'note').map((match) => ({ ...match, id: match.itemId }));
    const relatedNotes = oneCardPerNote(noteMatches)
      .map(({ note, hit: { score, snippet }, copies, privateOriginal }): UniversalNoteHit => ({
        id: note.id, title: note.title.trim() || 'Untitled Note', updatedAt: note.updatedAt, copies, privateOriginal,
        related: true, matchedTerms: [], score, excerpt: snippet ? 'Related · ' + snippet : 'Related by meaning'
      }));
    const relatedReminders = matches.flatMap(({ kind, itemId, score }): UniversalReminderHit[] => {
      const rem = kind === 'reminder' ? reminderById.get(itemId) : undefined;
      return rem ? [{
        id: rem.id, title: rem.title, completed: rem.completed, tag: rem.tag,
        related: true, matchedTerms: [], score, scheduleLabel: formatScheduleSummary(rem.schedule),
        subMatch: 'Related by meaning'
      }] : [];
    });
    return {
      notes: orderByMeaning(hits.notes, relatedNotes, limit, readAll, noteKey),
      reminders: orderByMeaning(hits.reminders, relatedReminders, limit, readAll)
    };
  }
  return Object.assign(search, { enrich });
}
