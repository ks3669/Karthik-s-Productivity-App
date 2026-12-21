import { describe, expect, it } from 'vitest';
import { SEED_NOTES_10 } from '../../domain/notes/seedNotes';
import type { ReminderItem } from '../../domain/reminders/types';
import {
  createNotesSearchIndex,
  createRemindersSearchIndex,
  extractNotePlainSections,
  formatDateMmDdYyyy,
  createWorkspaceSearch,
  splitTextByMatchedTerms
} from './searchEngine';

describe('Stage 1 fuzzy search engine & 10-note dataset', () => {
  it('provides 10 distinct ~600-word notes with unique subjects and valid dates', () => {
    expect(SEED_NOTES_10).toHaveLength(10);
    const titles = new Set(SEED_NOTES_10.map((n) => n.title));
    expect(titles.size).toBe(10);

    for (const note of SEED_NOTES_10) {
      const { bodyText } = extractNotePlainSections(note.html);
      const wordCount = bodyText.split(/\s+/).filter(Boolean).length;
      expect(wordCount).toBeGreaterThanOrEqual(470);
      expect(wordCount).toBeLessThanOrEqual(720);
      expect(formatDateMmDdYyyy(note.createdAt ?? note.updatedAt)).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    }
  });

  it('finds exact and fuzzy/typo queries across notes and highlights matched spans', () => {
    const index = createNotesSearchIndex(SEED_NOTES_10);

    // Deliberate typos: "consenus" -> consensus, "spectroscpy" -> spectroscopy
    const raftHits = index.search('raft consenus');
    expect(raftHits[0]?.id).toBe('seed-distributed-raft');
    expect(raftHits[0]?.matchedTerms.length).toBeGreaterThan(0);

    const webbHits = index.search('exoplanet spectroscpy');
    expect(webbHits[0]?.id).toBe('seed-exoplanet-spectroscopy');

    const coralHits = index.search('zooxanthellae bleaching');
    expect(coralHits[0]?.id).toBe('seed-coral-reefs');

    const highlighted = splitTextByMatchedTerms('Marine coral bleaching stress', ['coral', 'bleaching']);
    expect(highlighted.some((p) => p.matched && p.text.toLowerCase() === 'coral')).toBe(true);
    expect(highlighted.some((p) => p.matched && p.text.toLowerCase() === 'bleaching')).toBe(true);
  });

  it('surfaces real-time related notes with MM/DD/YYYY dates while typing', () => {
    const index = createNotesSearchIndex(SEED_NOTES_10);

    const related = index.findRelated(
      'new-draft-1',
      'Baking Notes',
      'Experimenting with randomized election timeouts and AppendEntries heartbeats for quorum consensus'
    );

    expect(related.length).toBeGreaterThan(0);
    expect(related[0].id).toBe('seed-distributed-raft');
    expect(related[0].title).toBe('Distributed Systems & Raft Consensus');
    expect(related[0].createdAtLabel).toBe('09/14/2026');
    expect(related[0].matchedTerms.some((t) => ['election', 'timeouts', 'quorum', 'consensus', 'randomized'].includes(t))).toBe(true);
  });

  it('supports fuzzy search across reminders and linked sub-reminders', () => {
    const reminders: ReminderItem[] = [
      {
        id: 'rem-1',
        title: 'Dentist appointment',
        tag: 'Urgent',
        completed: false,
        subReminders: [{ id: 'sub-1', title: 'Bring insurance card', completed: false }],
        schedule: { date: '2026-12-16', time: '14:00', repeat: 'none' }
      },
      {
        id: 'rem-2',
        title: 'Water balcony plants',
        tag: 'Today',
        completed: false,
        subReminders: [],
        schedule: null
      }
    ];

    const index = createRemindersSearchIndex(reminders);
    expect(index.searchIds('insurnce')?.has('rem-1')).toBe(true);
    expect(index.searchIds('balcny')?.has('rem-2')).toBe(true);
    expect(index.searchIds('insurnce')?.has('rem-2')).toBe(false);
    // Partial mid-word substrings and 1-char prefixes work reliably too
    expect(index.searchIds('lcony')?.has('rem-2')).toBe(true);
    expect(index.searchIds('d')?.has('rem-1')).toBe(true);
  });

  it('searches across both Notes and Reminders simultaneously for Universal Home Search', () => {
    const notes = SEED_NOTES_10.slice(0, 2);
    const reminders: ReminderItem[] = [
      {
        id: 'r-consensus',
        title: 'Review Raft consensus slides',
        tag: 'Today',
        completed: false,
        subReminders: [],
        schedule: { date: '2026-12-16', time: '10:00', repeat: 'none' }
      }
    ];

    const search = createWorkspaceSearch(notes, reminders);
    expect(search('   ')).toEqual({ notes: [], reminders: [] });
    expect(search('raft', 0)).toEqual({ notes: [], reminders: [] });
    const res = search('raft');
    expect(createWorkspaceSearch([], [])('raft')).toEqual({ notes: [], reminders: [] });
    expect(res.notes.map((n) => n.id)).toContain('seed-distributed-raft');
    expect(res.reminders.map((r) => r.id)).toEqual(['r-consensus']);

    const subMatched = createWorkspaceSearch(notes, [
      {
        id: 'starter_rem_1',
        title: 'Plan your daily workflow',
        tag: 'Today',
        completed: false,
        schedule: null,
        subReminders: [{ id: 's1', title: 'Run a 25m sprint in Focus Timer', completed: false }]
      }
    ])('sprint');
    expect(subMatched.reminders[0]?.id).toBe('starter_rem_1');
    expect(subMatched.reminders[0]?.subMatch).toBe('Sub-task: Run a 25m sprint in Focus Timer');
  });
});
