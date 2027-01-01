/** Letter sizes by their names in `tokens.css`. */
export type Size = 'xl' | 'ui' | 'xs' | '2xs';

const USUAL: Record<Size, number> = { xl: 20, ui: 13.5, xs: 12.5, '2xs': 11.5 };
let pen: CanvasRenderingContext2D | null | undefined;

/** How much bigger than usual the letters are that somebody chose in the browser: 1, or for example 1.25. */
export const lettersAreBigger = () => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;

/** How wide these words are on this device, in pixels. So a name only stands in a drawing where all of it has room. */
export function textWidth(words: string, size: Size): number {
  const root = getComputedStyle(document.documentElement);
  const pixels = (parseFloat(root.getPropertyValue(`--text-${size}`)) || 0) * (parseFloat(root.fontSize) || 16) || USUAL[size];
  pen ??= typeof CanvasRenderingContext2D === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!pen) return words.length * pixels * 0.52;
  pen.font = `${pixels}px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(words).width;
}
