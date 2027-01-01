/** Letter sizes by their names in `tokens.css`. */
export type Size = 'ui' | 'xs' | '2xs';

const USUAL: Record<Size, number> = { ui: 13.5, xs: 12.5, '2xs': 11.5 };
let pen: CanvasRenderingContext2D | null | undefined;

/** How much bigger than usual the letters are that somebody chose in the browser: 1, or for example 1.25. */
export const lettersAreBigger = () => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;

/**
 * How wide these words are on this device, in pixels. So a name only stands in a drawing where all of it has room. It
 * measures the letters of the page, so `weight` has to be the one that the words are drawn in.
 */
export function textWidth(words: string, size: Size, weight: 400 | 600 = 400): number {
  const root = getComputedStyle(document.documentElement);
  const pixels = (parseFloat(root.getPropertyValue(`--text-${size}`)) || 0) * (parseFloat(root.fontSize) || 16) || USUAL[size];
  pen ??= typeof CanvasRenderingContext2D === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!pen) return words.length * pixels * 0.52;
  pen.font = `${weight} ${pixels}px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(words).width;
}
