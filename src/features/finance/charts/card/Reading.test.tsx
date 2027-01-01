import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Named, Reading } from './Reading';

beforeEach(() => void vi.stubGlobal('React', React));
afterEach(() => void vi.unstubAllGlobals());

it('keeps the room of its longest words, which no screen reader hears', () => {
  const page = renderToStaticMarkup(<Reading words={<span>short</span>} longest={<span>much longer</span>} />);
  expect(page).toContain('<p><span>short</span></p><p aria-hidden="true"><span>much longer</span></p>');
  expect(renderToStaticMarkup(<Reading words={<span>short</span>} />).match(/<p/g)).toHaveLength(1);
});

it('has the name and the amount apart, so only the name can be cut off', () => {
  expect(renderToStaticMarkup(<Named name="Greenleaf Market" amount={123456} />)).toBe('<span class="finance-named"><strong>Greenleaf Market</strong> $1,234.56</span>');
});
