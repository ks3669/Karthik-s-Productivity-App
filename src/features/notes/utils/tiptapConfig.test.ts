// @vitest-environment jsdom
import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { sanitizeRichHtml } from '../../../core/security/sanitizeHtml';
import { createNoteTipTapExtensions } from './tiptapConfig';

describe('the note editor', () => {
  it('makes only what is still there after the note is saved', () => {
    const { nodes, marks } = getSchema(createNoteTipTapExtensions());
    const tags = [...Object.values(nodes), ...Object.values(marks)]
      .filter((type) => type.spec.toDOM)
      // How each one is written down: the tag comes first.
      .map((type) => (type.spec.toDOM as (item: unknown) => [string])(type.create())[0]);
    expect(tags).toEqual(expect.arrayContaining(['h1', 'li', 'strong', 'u']));
    expect(tags.filter((tag) => !sanitizeRichHtml(`<${tag}>x</${tag}>`).includes(`<${tag}`))).toEqual([]);
  });
});
