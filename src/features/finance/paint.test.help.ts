import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Works out which colour the browser would paint, from our style files and the elements that a test has drawn. The pages of
 * a test have no colours of their own. It knows what our files use: names of colours, `color-mix`, and `calc` with percents.
 */

/** Red, green and blue up to 255, and how much of what is behind it a colour hides, up to 1. */
type Colour = [number, number, number, number];
interface Rule { selector: string; weight: number; says: Map<string, string> }

/** More weight wins, and of the same weight the later one. So many names and attributes a selector has, and then so many tags. */
const weightOf = (selector: string) =>
  100 * (selector.match(/\.[\w-]+|\[[^\]]+\]|:(?!:|is\(|not\(|where\(|has\()[\w-]+/g) ?? []).length + (selector.match(/(?:^|[\s>+~(])[a-z]\w*/g) ?? []).length;

/** All rules that always count. What stands in `@media` is left out: nothing there gives a tint. */
function rulesOf(css: string): Rule[] {
  const found: Rule[] = [];
  const read = (text: string) => {
    let at = 0;
    while (at < text.length) {
      const open = text.indexOf('{', at);
      if (open < 0) return;
      const before = text.slice(at, open).split(';').at(-1)!.trim();
      let [end, depth] = [open + 1, 1];
      for (; depth; end += 1) depth += text[end] === '{' ? 1 : text[end] === '}' ? -1 : 0;
      const inside = text.slice(open + 1, end - 1);
      if (/^@layer/.test(before)) read(inside);
      else if (!before.startsWith('@')) {
        const says = new Map([...inside.matchAll(/(?:^|[;{])\s*(--[\w-]+|background(?:-color)?|fill|color)\s*:\s*([^;]+)/g)].map(([, name, value]) => [name!.replace('background-color', 'background'), value!.trim()]));
        if (says.size) found.push({ selector: before, weight: weightOf(before), says });
      }
      at = end;
    }
  };
  read(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  return found;
}

/** Cuts at every comma that is in no bracket. */
function parts(text: string): string[] {
  const all = [''];
  let depth = 0;
  for (const letter of text) {
    depth += letter === '(' ? 1 : letter === ')' ? -1 : 0;
    if (letter === ',' && !depth) all.push('');
    else all[all.length - 1] += letter;
  }
  return all.map((one) => one.trim());
}
/** '32% * 0.74 + 14%' in percent. Our files only add and multiply there. */
const percent = (text: string) => text.replace(/calc|[()%]/g, '').split(' + ').reduce((sum, one) => sum + one.split(' * ').reduce((all, number) => all * Number(number), 1), 0);

/** `over` on `under`, as it is seen. */
export const laidOn = (over: Colour, under: Colour): Colour =>
  [0, 1, 2].map((at) => over[at]! * over[3] + under[at]! * (1 - over[3])).concat(1) as Colour;

function colourFrom(text: string): Colour {
  if (text === 'transparent') return [0, 0, 0, 0];
  if (/^#[0-9a-f]{6}$/i.test(text)) return [1, 3, 5].map((at) => parseInt(text.slice(at, at + 2), 16)).concat(1) as Colour;
  const mixed = /^color-mix\(in srgb,(.+)\)$/.exec(text);
  if (!mixed) throw new Error(`This colour cannot be worked out: ${text}`);
  const [one, other] = parts(mixed[1]!).map((part) => {
    const [, colour, much] = /^(.+?)(?:\s+([\d.]+%|calc\(.+\)))?$/.exec(part)!;
    return { colour: colourFrom(colour!), much: much === undefined ? undefined : percent(much) };
  });
  const first = (one!.much ?? 100 - (other!.much ?? 50)) / 100;
  if (!(first >= 0 && first <= 1)) throw new Error(`These parts cannot be right: ${text}`);
  const clear = one!.colour[3] * first + other!.colour[3] * (1 - first);
  return [0, 1, 2].map((at) => (clear ? (one!.colour[at]! * one!.colour[3] * first + other!.colour[at]! * other!.colour[3] * (1 - first)) / clear : 0)).concat(clear) as Colour;
}

const brightness = (colour: Colour) => {
  const [red, green, blue] = colour.slice(0, 3).map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
};
/** From 1, the same colour twice, to 21, black on white. Words of our size need 4.5. */
export function contrast(one: Colour, other: Colour): number {
  const [light, dark] = [brightness(one), brightness(other)].sort((a, b) => b - a);
  return (light! + 0.05) / (dark! + 0.05);
}
export const nameOfColour = (colour: Colour) => `#${colour.slice(0, 3).map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;

/** Every look that `tokens.css` has, each by day and at night. */
export function looks(): Array<{ look: string; mode: 'light' | 'dark' }> {
  const names = new Set([...readFileSync(path.resolve('src/styles/tokens.css'), 'utf8').matchAll(/data-theme-palette='(\w+)'/g)].map(([, name]) => name!));
  return [...names].flatMap((look) => (['light', 'dark'] as const).map((mode) => ({ look, mode })));
}

/** Reads these style files, and then says for any element which colour it has. Ask for a new one after the look has changed. */
export function painter(files: readonly string[]) {
  const rules = files.flatMap((file) => rulesOf(readFileSync(path.resolve('src', file), 'utf8')));
  const known = new Map<Element, Map<string, string>>();
  /** What the rules say about this element itself. */
  const saysOf = (element: Element) => {
    const before = known.get(element);
    if (before) return before;
    const says = new Map<string, string>();
    for (const rule of rules.filter(({ selector }) => element.matches(selector)).sort((a, b) => a.weight - b.weight)) for (const [name, value] of rule.says) says.set(name, value);
    const own = (element as HTMLElement).style;
    for (const name of Array.from(own ?? [])) says.set(name, own.getPropertyValue(name));
    known.set(element, says);
    return says;
  };
  /** The nearest element, this one or one around it, for which something is said. */
  const find = (element: Element | null, name: string): { value: string; at: Element } | undefined => {
    for (let at = element; at; at = at.parentElement) {
      const value = saysOf(at).get(name);
      if (value !== undefined && value !== 'inherit') return { value, at };
    }
    return undefined;
  };
  /** Puts in what each name stands for. A name is looked up where it is used in the rules, and not where the colour is seen. */
  const whole = (value: string, at: Element): string => value.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
    const found = find(at, name);
    if (!found) throw new Error(`Nobody says what ${name} is`);
    return whole(found.value, found.at);
  });
  return {
    /** The colour of words goes on to all elements inside. */
    words(element: Element): Colour {
      const found = find(element, 'color')!;
      return colourFrom(whole(found.value, found.at));
    },
    /** What an element itself is filled with. Without that there is nothing to look at, so a wrong name of a class is no quiet pass. */
    fill(element: Element, by: 'background' | 'fill'): Colour {
      const value = saysOf(element).get(by);
      if (!value) throw new Error(`No ${by} for ${element.className.toString() || element.parentElement?.className}`);
      return colourFrom(whole(value, element));
    }
  };
}
