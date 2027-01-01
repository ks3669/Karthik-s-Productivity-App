import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Every colour, letter size and weight has a name in src/styles/tokens.css, and every class has
// one home. One extra "just here" at a time is how the app once had 62 letter sizes, 90 shadows
// and 243 rules with !important. If something is missing, add it to tokens.css or controls.css.
const TOKENS = 'styles/tokens.css';
const SHARED = ['styles/base.css', 'styles/controls.css', 'styles/lines.css'];
/** Pictures and other companies' marks have colours of their own. ThemeContext's are tested against tokens.css. */
const OWN_COLOURS = ['core/ui/SnowfallLayer.tsx', 'core/avatar/', 'core/auth/AuthModal.tsx', 'core/theme/ThemeContext.tsx'];

const COLOUR = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;
const withoutComments = css => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Splits "a, :is(b, c) d" into "a" and ":is(b, c) d". */
function selectors(list) {
  const found = [''];
  let depth = 0;
  for (const letter of list) {
    if (letter === '(') depth++;
    if (letter === ')') depth--;
    if (letter === ',' && !depth) found.push('');
    else found[found.length - 1] += letter;
  }
  return found.map(selector => selector.trim());
}

/** What one stylesheet does that belongs in tokens.css. */
export function cssProblems(css, file = '') {
  const problems = [];
  for (const [, name, value] of withoutComments(css).matchAll(/([\w-]+)\s*:\s*([^;{}]+)[;}]/g)) {
    const line = `${name}: ${value.trim()}`;
    if (COLOUR.test(value)) problems.push('raw colour: ' + line);
    if (name === 'font-size' && !/^(var\(--text-[\w-]+\)|inherit)$/.test(value.trim())) problems.push('letter size without a name: ' + line);
    if (name === 'font-weight' && !/^(400|500|600|inherit)$/.test(value.trim())) problems.push('weight other than 400, 500 or 600: ' + line);
    // Only the rule for people who asked for less motion may win over everything.
    if (value.includes('!important') && file !== 'styles/base.css') problems.push('!important: ' + line);
  }
  return problems;
}

/** What one component does that belongs in a class. */
export function codeProblems(code, file = '') {
  const problems = [];
  for (const [utility] of code.matchAll(/(?<=["'`\s:])-?[a-z][a-z-]*-\[[^\]\s"'`]+\]/g)) problems.push('one-off value: ' + utility);
  // The names Tailwind normally has. They are switched off in tokens.css, so they would do nothing.
  for (const [utility] of code.matchAll(/(?<=["'`\s:])(font-(thin|light|bold|extrabold|black)|text-(lg|[2-9]xl|white|black)|rounded-[2-4]xl|shadow-(sm|md|lg|xl|2xl|inner)|(bg|text|border|ring|from|via|to)-[a-z]+-\d{2,3})(?=["'`\s/])/g))
    problems.push('switched off, does nothing: ' + utility);
  if (/\b(fontSize|fontWeight)\s*:/.test(code)) problems.push('letter size or weight inside a component');
  // It holds the new page back until the old one has faded away. After two quick presses the old one
  // sometimes never went, and stayed on the screen under the name of another page. Use .fade-in.
  if (/mode=(["'])wait\1/.test(code)) problems.push('mode="wait" can leave an old page on the screen');
  if (!OWN_COLOURS.some(place => file.startsWith(place)))
    for (const [, colour] of code.matchAll(/["'`](#[0-9a-f]{3,8}|(?:rgb|hsl)a?\([^"'`]*)["'`]/gi)) problems.push('raw colour: ' + colour);
  return problems;
}

/**
 * All styles are global, so the same class in two areas changes both. A rule of an area has to
 * start with a class of that area. `.my-area .btn` is fine, `.btn` alone is not.
 */
export function classClashes(sheets) {
  const homes = new Map();
  for (const [file, css] of sheets) {
    const own = new Set();
    for (const [, list] of withoutComments(css).matchAll(/([^{};]+)\{/g)) {
      if (list.trim().startsWith('@')) continue;
      for (const selector of selectors(list)) {
        const first = selector.match(/\.(-?[A-Za-z_][\w-]*)/)?.[1];
        // The shared files may mention an area's class. They only own what stands alone.
        if (first && (!SHARED.includes(file) || /^\.[\w-]+(::?[\w-]+)*$/.test(selector))) own.add(first);
      }
    }
    for (const name of own) homes.set(name, [...homes.get(name) ?? [], file]);
  }
  return [...homes].filter(([, files]) => files.length > 1).map(([name, files]) => `.${name} belongs to both ${files.join(' and ')}`);
}

const channels = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
const brightness = hex => {
  const [r, g, b] = channels(hex).map(value => value / 255).map(value => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** From 1 (the same colour) to 21 (black on white). */
export function contrast(one, other) {
  const [light, dark] = [brightness(one), brightness(other)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

/** WCAG AA asks for 4.5 for words and 3 for signs and the edge of a control. The main text gets more. */
const PAGE = ['pal-bg', 'pal-card', 'pal-card-alt'];
const PAIRS = [
  ['pal-text', [...PAGE, 'pal-accent-soft', 'above', 'lifted', 'picked'], 7],
  // The words somebody looks for. The quiet colour of the words around them is too faint on the mark.
  ['pal-text', ['pal-mark'], 4.5],
  ['pal-text-muted', [...PAGE, 'pal-accent-soft', 'above'], 4.5],
  ['pal-accent', [...PAGE, 'pal-accent-soft'], 4.5],
  ['pal-accent-contrast', ['pal-accent'], 4.5],
  ['pal-danger', [...PAGE, 'pal-danger-soft'], 4.5],
  ['pal-ok', PAGE, 4.5],
  ['pal-warn', PAGE, 4.5],
  ['pal-outline', ['pal-bg', 'pal-card'], 3],
  ['late', PAGE, 4.5],
  ['ai', PAGE, 4.5],
  // The sign of an area on its own fill. On phones its word stands below it in the same colour.
  ...[1, 2, 3, 4, 5].flatMap(area => [[`area-${area}`, [`tile-${area}`], 3], [`area-${area}`, ['pal-bg'], 4.5]])
];
/** The soft box around a reminder in the calendar: to be seen in every look, and what is in it to be read. It is never in a window. */
const BOX_PAIRS = [
  ['chip', ['pal-bg'], 1.15],
  ['pal-text', ['chip', 'chip-lit'], 7],
  ['pal-text-muted', ['chip', 'chip-lit'], 4.5],
  ['late', ['chip', 'chip-lit'], 4.5],
  // The word of a category stands next to its dot in most places, but a tiny dot has to be strong anyway.
  ...['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'].map(name => [`dot-${name}`, ['pal-bg', 'chip'], 2.6])
];
/** The left menu. A look may give it colours of its own. */
const MENU_PAIRS = [
  ['pal-text', ['pal-sidebar'], 7],
  ['pal-text-muted', ['pal-sidebar'], 4.5],
  ['late', ['pal-sidebar'], 4.5],
  ...['pal-accent', 'area-1', 'area-2', 'area-3', 'area-4', 'area-5'].map(sign => [sign, ['pal-sidebar'], 3])
];

/** In a menu or a window at night. The quiet fill of a button has to stand out from what it lies on. */
const WINDOW_PAIRS = [...PAIRS, ['tint', ['above'], 1.15]];

/** Under the mouse a button has another fill. Its words have to stay readable there. */
const UNDER_THE_MOUSE = { '.btn': 'pal-text', '.btn-primary': 'pal-accent-contrast', '.btn-danger': 'pal-danger' };

/** The words that are too faint to read, in any of the six looks by day or night. */
export function faintWords(tokens, controls) {
  const css = withoutComments(tokens);
  const pressed = Object.entries(UNDER_THE_MOUSE).map(([button, words]) => {
    const fill = withoutComments(controls).split(`\n  ${button}:hover:not(:disabled) {`)[1]?.match(/^\s*background: ([^;]+);/)?.[1];
    if (!fill) throw new Error('No fill under the mouse for ' + button);
    return [words, [fill], 4.5];
  });
  const values = (selector, needed = true) => {
    const start = css.indexOf('\n' + selector + ' {');
    if (start < 0 && needed) throw new Error('No colours for ' + selector);
    return start < 0 ? [] : [...css.slice(start, css.indexOf('}', start)).matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]);
  };
  const night = "[data-active-mode='dark']";
  const looks = [...new Set([...css.matchAll(/data-theme-palette='(\w+)'/g)].map(match => match[1]))];
  if (looks.length < 6) throw new Error('Looks are missing from tokens.css');
  const problems = [];
  for (const look of looks) for (const dark of [false, true]) {
    const chosen = `body[data-theme-palette='${look}']`;
    const page = Object.fromEntries([
      ...values('body'), ...(dark ? values('body' + night) : []), ...values(chosen), ...(dark ? values(chosen + night) : [])
    ]);
    const measure = (colours, pairs, place) => {
      const colour = value => {
        if (/^#[0-9a-f]{6}$/i.test(value)) return value;
        if (value === 'transparent') return colour(colours['pal-bg']);
        const name = value?.match(/^var\(--([\w-]+)\)$/)?.[1];
        if (name) return colour(colours[name]);
        const mixed = value?.match(/^color-mix\(in srgb, (.+) (\d+)%, (.+)\)$/);
        if (!mixed) throw new Error(`${look}: this colour cannot be measured: ${value}`);
        const [over, under] = [channels(colour(mixed[1])), channels(colour(mixed[3]))];
        return '#' + over.map((part, at) => Math.round(part * mixed[2] / 100 + under[at] * (1 - mixed[2] / 100)).toString(16).padStart(2, '0')).join('');
      };
      for (const [front, backs, enough] of pairs) for (const back of backs) {
        const found = contrast(colour(colours[front]), colour(colours[back] ?? back));
        if (!(found >= enough)) problems.push(`${look} ${dark ? 'dark' : 'light'}: ${front} on ${back}${place} is ${found.toFixed(2)}, needs ${enough}`);
      }
    };
    measure(page, [...PAIRS, ...BOX_PAIRS, ...pressed], '');
    measure({ ...page, ...Object.fromEntries(values(chosen + ' .ws-sidebar', false)) }, MENU_PAIRS, ' in the left menu');
    if (dark) measure({ ...page, ...Object.fromEntries(values(`body${night} :is(.menu, .dialog, .panel)`)) }, [...WINDOW_PAIRS, ...pressed], ' in a window');
  }
  return problems;
}

/** A name that nobody gave a value. The browser says nothing and leaves the colour or the space out. */
export function unknownNames(sheets, code) {
  const known = new Set([
    ...sheets.flatMap(([, css]) => [...withoutComments(css).matchAll(/(--[\w-]+)\s*:/g)].map(match => match[1])),
    ...code.flatMap(text => [...text.matchAll(/["'`](--[\w-]+)["'`]/g)].map(match => match[1]))
  ]);
  return sheets.flatMap(([file, css]) => [...new Set([...withoutComments(css).matchAll(/var\((--[\w-]+)\s*\)/g)].map(match => match[1]))]
    .filter(name => !known.has(name) && !name.startsWith('--tw-')).map(name => `${file} uses ${name}, which has no value anywhere`));
}

export function checkStyle(root = path.resolve('src')) {
  const files = readdirSync(root, { recursive: true }).map(file => file.split(path.sep).join('/'));
  const read = file => readFileSync(path.join(root, file), 'utf8');
  const sheets = files.filter(file => file.endsWith('.css') && file !== TOKENS).map(file => [file, read(file)]);
  const code = files.filter(file => /\.tsx?$/.test(file) && !/\.(test|spec)\./.test(file));
  const problems = [
    ...sheets.flatMap(([file, css]) => cssProblems(css, file).map(problem => file + ' ' + problem)),
    ...code.flatMap(file => codeProblems(read(file), file).map(problem => file + ' ' + problem)),
    ...classClashes(sheets),
    ...unknownNames([...sheets, [TOKENS, read(TOKENS)]], code.map(read)),
    ...faintWords(read(TOKENS), read('styles/controls.css'))
  ];
  if (problems.length) throw new Error('The look is described in src/styles. Use its names instead:\n' + problems.join('\n'));
  console.log('Colours, letter sizes, class names and contrast passed');
}
