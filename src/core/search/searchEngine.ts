import type { DejaVuMatch } from './similarity';
import MiniSearch from 'minisearch';
import type { NoteItem } from '../../domain/notes/types';
import type { ReminderItem } from '../../domain/reminders/types';
import { formatScheduleSummary } from '../../domain/reminders/schedule';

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
    const clean = decodeEntities(match[1].replace(/<[^>]+>/g, ' '))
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
  createdAt: number;
}

export interface NoteSearchHit {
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

export function createNotesSearchIndex(notes: NoteItem[]): NotesSearchIndex {
  const mini = new MiniSearch<IndexedNoteDoc>({
    fields: ['title', 'headings', 'body'],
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
      createdAt: note.createdAt ?? note.updatedAt,
      titleLower: title.toLowerCase(),
      haystack: `${title} ${headingsText} ${bodyText}`.toLowerCase()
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
    const hitMap = new Map<string, { id: string; score: number; matchedTerms: string[]; body: string }>();

    // Exact & mid-word substring matching (handles 1-char queries, punctuation, hyphens, partial words)
    for (const doc of docs) {
      const fullMatch = doc.haystack.includes(qLower);
      const allWordsMatch = queryWords.length > 0 && queryWords.every((w) => doc.haystack.includes(w));
      if (fullMatch || allWordsMatch) {
        hitMap.set(doc.id, {
          id: doc.id,
          score: fullMatch && doc.titleLower.includes(qLower) ? 10 : 5,
          matchedTerms: queryWords,
          body: doc.body
        });
      }
    }

    // Add MiniSearch fuzzy/prefix matches for typo tolerance
    if (q.length >= 2) {
      try {
        let results = mini.search(q, { combineWith: 'AND', prefix: true, fuzzy: 0.22 });
        if (results.length === 0) {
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
            hitMap.set(id, { id, score: res.score, matchedTerms: terms, body });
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

export interface ReminderSearchHit {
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
          matchedTerms: queryWords
        });
      }
    }

    // Add MiniSearch fuzzy/prefix matches for typo tolerance
    if (q.length >= 2) {
      try {
        let results = mini.search(q, { combineWith: 'AND', prefix: true, fuzzy: 0.22 });
        if (results.length === 0) {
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
            hitMap.set(id, { id, score: r.score, matchedTerms: terms });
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

export interface UniversalNoteHit {
  related?: boolean;
  shared?: boolean;
  sharedPeer?: string;
  id: string;
  title: string;
  excerpt: string;
  matchedTerms: string[];
  updatedAt: number;
  score: number;
}

export interface UniversalReminderHit {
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
 * Pure $0 local universal search across both Notes and Reminders for the Home bar
 * and Command Palette, reusing the existing MiniSearch indexes cleanly.
 */
export function createWorkspaceSearch(notes: NoteItem[], reminders: ReminderItem[]) {
  const noteById = new Map(notes.map((n) => [n.id, n]));
  const reminderById = new Map(reminders.map((r) => [r.id, r]));
  const noteIndex = createNotesSearchIndex(notes);
  const reminderIndex = createRemindersSearchIndex(reminders);

  const search = (query: string, limitPerGroup = 6): {
    notes: UniversalNoteHit[];
    reminders: UniversalReminderHit[];
  } => {
    const q = query.trim();
    if (!q) return { notes: [], reminders: [] };

    const noteHits = noteIndex
      .search(q)
      .slice(0, limitPerGroup)
      .map((hit) => {
        const note = noteById.get(hit.id);
        if (!note) return null;
        return {
          id: note.id,
          title: note.title.trim() || 'Untitled Note',
          excerpt: hit.excerpt,
          matchedTerms: hit.matchedTerms,
          updatedAt: note.updatedAt,
          score: hit.score
        };
      })
      .filter((v): v is UniversalNoteHit => Boolean(v));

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
          score: hit.score
        };
      })
      .filter((v): v is UniversalReminderHit => Boolean(v))
      .sort((a, b) => Number(a.completed) - Number(b.completed) || b.score - a.score)
      .slice(0, limitPerGroup);

    return { notes: noteHits, reminders: reminderHits };
  };

  // Append only. A late semantic match must never displace an exact result.
  function enrich(hits: ReturnType<typeof search>, matches: DejaVuMatch[], limit: number) {
    // When fuzzy hits fill a group, allow one related result underneath
    // rather than moving the existing click targets during typing.
    const noteLimit = Math.max(limit, hits.notes.length + 1);
    const reminderLimit = Math.max(limit, hits.reminders.length + 1);
    const notes = hits.notes.slice();
    const reminders = hits.reminders.slice();
    for (const { kind, itemId, score, snippet } of matches) {
      if (kind === 'note') {
        const note = noteById.get(itemId);
        if (!note || notes.length >= noteLimit || notes.some(hit => hit.id === itemId)) continue;
        notes.push({
          id: note.id, title: note.title.trim() || 'Untitled Note', updatedAt: note.updatedAt,
          related: true, matchedTerms: [], score, excerpt: snippet ? 'Related · ' + snippet : 'Related by meaning'
        });
      } else {
        const rem = reminderById.get(itemId);
        if (!rem || reminders.length >= reminderLimit || reminders.some(hit => hit.id === itemId)) continue;
        reminders.push({
          id: rem.id, title: rem.title, completed: rem.completed, tag: rem.tag,
          related: true, matchedTerms: [], score, scheduleLabel: formatScheduleSummary(rem.schedule),
          subMatch: 'Related by meaning'
        });
      }
    }
    return { notes, reminders };
  }
  return Object.assign(search, { enrich });
}
