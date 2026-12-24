import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Every colour, letter size and weight has a name in src/styles/tokens.css, and every class has
// one home. One extra "just here" at a time is how the app once had 62 letter sizes, 90 shadows
// and 243 rules with !important. If something is missing, add it to tokens.css or controls.css.
const TOKENS = 'styles/tokens.css';
const SHARED = ['styles/base.css', 'styles/controls.css'];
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

/** WCAG AA asks for 4.5 for words and 3 for the edge of a control. The main text gets more. */
const PAIRS = [
  ['text', ['bg', 'sidebar', 'card', 'card-alt', 'accent-soft'], 7],
  ['text-muted', ['bg', 'sidebar', 'card', 'card-alt', 'accent-soft'], 4.5],
  ['accent', ['bg', 'card', 'card-alt', 'accent-soft'], 4.5],
  ['accent-contrast', ['accent'], 4.5],
  ['danger', ['bg', 'card', 'card-alt', 'danger-soft'], 4.5],
  ['ok', ['bg', 'card', 'card-alt'], 4.5],
  ['warn', ['bg', 'card', 'card-alt'], 4.5],
  ['outline', ['bg', 'card'], 3]
];

/** The words that are too faint to read, in any of the five looks by day or night. */
export function faintWords(tokens) {
  const css = withoutComments(tokens);
  const values = selector => {
    const start = css.indexOf('\n' + selector + ' {');
    if (start < 0) throw new Error('No colours for ' + selector);
    return [...css.slice(start, css.indexOf('}', start)).matchAll(/--pal-([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]);
  };
  const night = "[data-active-mode='dark']";
  const palettes = [...new Set([...css.matchAll(/data-theme-palette='(\w+)'/g)].map(match => match[1]))];
  if (palettes.length < 4) throw new Error('Looks are missing from tokens.css');
  const problems = [];
  for (const palette of ['', ...palettes]) for (const dark of [false, true]) {
    const chosen = palette ? `body[data-theme-palette='${palette}']` : '';
    const colours = Object.fromEntries([
      ...values('body'), ...(dark ? values('body' + night) : []),
      ...(chosen ? values(chosen) : []), ...(chosen && dark ? values(chosen + night) : [])
    ]);
    const colour = name => {
      const mixed = colours[name].match(/^color-mix\(in srgb, var\(--pal-([\w-]+)\) (\d+)%, var\(--pal-([\w-]+)\)\)$/);
      if (!mixed) return colours[name];
      const [over, under] = [channels(colour(mixed[1])), channels(colour(mixed[3]))];
      return '#' + over.map((value, at) => Math.round(value * mixed[2] / 100 + under[at] * (1 - mixed[2] / 100)).toString(16).padStart(2, '0')).join('');
    };
    for (const [front, backs, enough] of PAIRS) for (const back of backs) {
      const found = contrast(colour(front), colour(back));
      if (!(found >= enough)) problems.push(`${palette || 'monochrome'} ${dark ? 'dark' : 'light'}: ${front} on ${back} is ${found.toFixed(2)}, needs ${enough}`);
    }
  }
  return problems;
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
    ...faintWords(read(TOKENS))
  ];
  if (problems.length) throw new Error('The look is described in src/styles. Use its names instead:\n' + problems.join('\n'));
  console.log('Colours, letter sizes, class names and contrast passed');
}
