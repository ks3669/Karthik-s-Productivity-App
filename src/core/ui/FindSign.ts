import { createLucideIcon } from 'lucide-react';

/**
 * The sign for finding, the same everywhere: a glass with an opening where the light falls in, and its handle on its
 * own. It is drawn like the other signs, so it takes their size and colour, and it still reads at 16 pixels.
 */
export const FindSign = createLucideIcon('find', [
  ['path', { d: 'M6 4.2a7.6 7.6 0 1 1-2.9 4.1', key: 'glass' }],
  ['path', { d: 'm18.3 18.3 2.5 2.5', strokeWidth: '3', key: 'handle' }]
]);
