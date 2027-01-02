import { describe, expect, it } from 'vitest';
import { readHtml } from './html.mjs';

/** Which text of a page a person really sees. What only a style sheet hides cannot be known here. */
const TRUE = 'Students get 50% off every plan.';
const P = `<p>${TRUE}</p>`;
const MENU = 'Home, about us, find a shop near you, help and contact, our stories, buy a gift card';
const sees = (body) => readHtml(`<html><body><p>${MENU}</p>${body}</body></html>`).blocks.some((text) => text.includes(TRUE));

describe('the own style of a part of the page', () => {
  it.each([
    ['font-size:0', 'font-size:10px'], ['font-size: 0px', 'font-size: 0.8em'], ['opacity:0', 'opacity:0.9'], ['opacity: 0.0', 'opacity: 1'], ['opacity:0%', 'opacity:50%'],
    ['visibility:collapse', 'visibility:visible'], ['content-visibility:hidden', 'content-visibility:auto'],
    ['height:0;overflow:hidden', 'height:0'], ['height:0;overflow:hidden;transition:color 1s', 'height:0;transition:height 200ms ease;overflow:hidden'], ['max-height:0px; overflow: hidden', 'max-height:50px; overflow: hidden'], ['width:0;overflow:hidden', 'min-width:0;overflow:hidden'],
    ['position:absolute;clip:rect(0,0,0,0);width:1px;height:1px;overflow:hidden', 'position:absolute;width:100px;height:100px;overflow:hidden'],
    ['position:absolute;clip-path:inset(50%)', 'position:absolute;clip-path:inset(5%)'],
    ['position:absolute;left:-9999px', 'position:absolute;left:-9px'], ['position:fixed;top:-10000px', 'left:-9999px'], ['text-indent:-9999px', 'text-indent:-9px'], ['margin-left:-9999px', 'margin-left:-20px'],
    ['/*a*/display:none', '/*display:none*/color:red'], ['color:red;/* b */ display : none', 'color:red;display:block'], ['display&#58;none', 'display&#58;block'],
    ['DISPLAY:NONE', 'DISPLAY:BLOCK'], ['display:none !important;display:block', 'display:none;display:block'], ['display:block;display:none', 'display:inline-block']
  ])('hides it with %s, and not with %s', (hides, shows) => {
    expect(sees(`<div style="${hides}">${P}</div>`)).toBe(false);
    expect(sees(`<div style="${shows}">${P}</div>`)).toBe(true);
  });
});

describe('a page that is see-through as a whole', () => {
  it('is read, because a script must show it at once', () => {
    const page = (menu) => readHtml(`<title>Lumora</title><body>${menu}<div style="opacity:0"><h1>Lumora</h1><p>${MENU}</p>${P}</div></body>`);
    expect(page('').blocks).toEqual(['Lumora', MENU, TRUE]);
    expect(page('').title).toBe('Lumora');
    expect(page('<p>Wait</p>').blocks).toEqual(['Wait', 'Lumora', MENU, TRUE]);
    // With other text to read, nobody can say that this part will ever be seen.
    expect(page(`<p>${MENU}</p>`).blocks).toEqual([MENU]);
    expect(readHtml(`<body><div style="display:none"><p>${MENU}</p>${P}</div></body>`).blocks).toEqual([]);
  });
});

describe('the end of a hidden part', () => {
  it.each([
    ['</p>', `<div hidden></p>${P}</div>`], ['</form>', `<div hidden></form>${P}</div>`], ['</article>', `<div hidden><section></article>${P}</section></div>`], ['</li>', `<div hidden></li>${P}</div>`],
    ['</body>', `<div hidden></body>${P}</div>`], ['</form> of a form around it', `<form><div hidden></form>${P}</div>`], ['</p> of a paragraph before it', `<p>a<div hidden></p>${P}</div>`]
  ])('is not %s when nothing of that kind is open in it', (_, body) => {
    expect(sees(body)).toBe(false);
  });

  it.each([
    ['its own end', `<div hidden><p>a</p></div>${P}`], ['the end of an article around it', `<article><div hidden><p>a</p></article>${P}`], ['the end of the list around it', `<ul><li hidden>a</ul>${P}`],
    ['the end of a paragraph around a span', `<p>a <span hidden>b</p>${P}`], ['the end of the cell around it', `<table><tr><td><div hidden>a</td><td>${TRUE}</td></tr></table>`]
  ])('is %s', (_, body) => {
    expect(sees(body)).toBe(true);
  });
});

describe('an order of React', () => {
  const part = `<div hidden id="S:0">${P}</div>`;
  const ORDER = '$RC("B:0","S:0")';
  it.each([
    ['in a script', `<script>${ORDER}</script>`], ['with a number against strangers', `<script nonce="a1">${ORDER}</script>`], ['behind the words that explain it to the browser', `<script>$RB=[];$RC=function(a,b){var c="//";b.data='"'};${ORDER}</script>`],
    ['behind a note', `<script>/* now */ ${ORDER}</script>`], ['on its own line', `<script>\n// show it\n${ORDER}\n</script>`]
  ])('counts %s', (_, more) => {
    expect(sees(part + more)).toBe(true);
  });

  it.each([
    ['in a note of the page', `<!-- <script>${ORDER}</script> -->`], ['in the text', `<p>Use ${ORDER} to show it.</p>`], ['in the value of a tag', `<p title='<script>${ORDER}</script>'>x</p>`],
    ['in a note of a script', `<script>// ${ORDER}</script>`], ['in a long note of a script', `<script>/* ; ${ORDER} */</script>`], ['in the words of a script', `<script>var a='${ORDER}'</script>`], ['in other words of a script', `<script>var a=\`;${ORDER}\`</script>`],
    ['in data', `<script type="application/json">${ORDER}</script>`], ['in a style', `<style>${ORDER}</style>`], ['in a text field', `<textarea><script>${ORDER}</script></textarea>`]
  ])('does not count %s', (_, more) => {
    expect(sees(part + more)).toBe(false);
    expect(sees(more + part)).toBe(false);
  });

  it('only takes away the word "hidden", and no style', () => {
    expect(sees(`<div hidden id="S:0" style="display:none">${P}</div><script>${ORDER}</script>`)).toBe(false);
    expect(sees(`<div hidden id="S:0" style="color:red">${P}</div><script>${ORDER}</script>`)).toBe(true);
  });
});
