// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { getNoteWordCount, isNoteEffectivelyEmpty, summarizeNoteOneSentence } from './noteSummary';

describe('noteSummary utilities', () => {
  it('detects completely empty or whitespace-only notes accurately', () => {
    expect(isNoteEffectivelyEmpty('', '')).toBe(true);
    expect(isNoteEffectivelyEmpty('   \t\n ', '')).toBe(true);
    expect(isNoteEffectivelyEmpty(' ', '<p>   </p><p>&nbsp;</p>')).toBe(true);
    expect(isNoteEffectivelyEmpty(' ', '<ol><li><p>  </p></li></ol>')).toBe(true);

    expect(isNoteEffectivelyEmpty('a', '')).toBe(false);
    expect(isNoteEffectivelyEmpty('', '<p>hi</p>')).toBe(false);
    expect(isNoteEffectivelyEmpty('', '<p> 1 </p>')).toBe(false);
  });

  it('summarizes biographical multi-sentence prose naturally without dangling word cuts', () => {
    const bioHtml =
      '<p>Karthik Srivathsan Sekar is a Software Development Engineer with a background in computer science from Northern Arizona University. Based in Houston, he focuses on backend development, cloud deployments, and building practical web applications with modern AI tools. Outside of coding, he enjoys exploring national parks, taking road trips across the Southwest, and discovering great local food spots.</p>';

    const summary = summarizeNoteOneSentence({ title: 'About Karthik', html: bioHtml });
    expect(summary).toBe(
      'Profiles Karthik Srivathsan Sekar, a Software Development Engineer focusing on backend development, cloud deployments, and practical web applications with modern AI tools, with personal interests in national parks, road trips across the Southwest, and great local food spots.'
    );
    expect(summary).not.toContain('is a,');
    expect(summary).not.toContain('he focuses,');
  });

  it('summarizes checklists, structured outlines, and short prose cleanly', () => {
    const checklistHtml =
      '<h2>Launch Prep</h2>' +
      '<ul data-type="taskList">' +
      '<li data-type="taskItem" data-checked="true"><p>Fix padding</p></li>' +
      '<li data-type="taskItem" data-checked="false"><p>Verify dark mode</p></li>' +
      '</ul>';

    expect(summarizeNoteOneSentence({ title: 'Release', html: checklistHtml })).toBe(
      'Launch Prep checklist with 1 open task, including Verify dark mode.'
    );

    const outlineHtml =
      '<h1>Architecture</h1>' +
      '<ol><li><p>Core storage layer</p></li><li><p>Feature modules</p></li></ol>';
    expect(summarizeNoteOneSentence({ title: 'Design', html: outlineHtml })).toBe(
      'Structured outline on Architecture covering Core storage layer and Feature modules.'
    );

    const proseHtml = '<p>Remember to drink water regularly. Track morning steps.</p>';
    expect(summarizeNoteOneSentence({ title: 'Health', html: proseHtml })).toBe(
      'Covers drink water regularly, along with track morning steps.'
    );
    expect(getNoteWordCount(proseHtml)).toBe(8);
  });
});
