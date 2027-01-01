import { describe, expect, it } from 'vitest';
import { decode, readHtml } from './html.mjs';

const blocksOf = (html) => readHtml(html).blocks;

describe('what a person sees of a page', () => {
  it('keeps a sentence together over bold words and links, and takes paragraphs apart', () => {
    expect(blocksOf('<p>Students get\n  <b>20%</b> <a href="/x">off</a>.</p><p>Everybody pays $9.</p>')).toEqual(['Students get 20% off.', 'Everybody pays $9.']);
  });

  it('leaves out scripts, styles, notes and other things that nobody reads', () => {
    const html = '<style>p{}</style><script>var a = "<p>Students save 90%</p>";</script><!-- <p>Teachers save 80%</p> --><noscript>Seniors save 70%</noscript><svg><title>Star</title><text>free</text></svg><template><p>x</p></template><p>Here</p>';
    expect(blocksOf(html)).toEqual(['Here']);
    expect(readHtml(`<title>Real</title>${html}`).title).toBe('Real');
  });

  it('puts a space between two labels that stand side by side', () => {
    expect(blocksOf('<div><span>$6.99</span><span>per month</span></div>')).toEqual(['$6.99 per month']);
    expect(blocksOf('<p><span>S</span><span>tudents</span></p>')).toEqual(['Students']);
  });

  it('reads raised cents as cents, and leaves out the number of a footnote', () => {
    expect(blocksOf('<p>Students pay $6<sup>99</sup> a month.<sup>1</sup></p>')).toEqual(['Students pay $6.99 a month.']);
    expect(blocksOf('<p>Students save 71%<sup>2</sup> today<sup>*</sup></p>')).toEqual(['Students save 71% today']);
    expect(blocksOf('<p>The 5<sup>th</sup> year</p>')).toEqual(['The 5th year']);
  });

  it('takes a row of links for a menu, and two links in one sentence for a sentence', () => {
    expect(blocksOf('<nav><a href="/a">Jobs for $18</a> | <a href="/b">Student discount</a></nav>')).toEqual(['Jobs for $18 |', 'Student discount']);
    expect(blocksOf('<p><a href="/a">Students</a> and <a href="/b">teachers</a> save 5%.</p>')).toEqual(['Students and teachers save 5%.']);
  });

  it('keeps a line break, and takes one in the source for a space', () => {
    expect(blocksOf('<p>Students: 10% off<br>Seniors:\n15% off</p>')).toEqual(['Students: 10% off\nSeniors: 15% off']);
  });

  it('turns signs that are written as codes into signs', () => {
    expect(decode('Barnes &amp; Co&#39;s &#x24;5 &ndash; you&rsquo;re&nbsp;in &unknown; &#99999999;')).toBe('Barnes & Co\'s $5 – you’re in &unknown; ');
  });

  it('gives links with their words, and the label of a picture link', () => {
    expect(readHtml('<a class="a>b" href="/student?a=1&amp;b=2"> Student <b>plan</b> </a><a href=/plain>Plain</a><a aria-label="Home" href="/"></a><a>no link</a>').links)
      .toEqual([{ href: '/student?a=1&b=2', words: 'Student plan' }, { href: '/plain', words: 'Plain' }, { href: '/', words: 'Home' }]);
  });

  it('finds the names a page gives itself, and not those of what it sells', () => {
    const data = { '@graph': [{ '@type': 'WebSite', name: 'Fernwood &amp; Sons', publisher: { '@type': 'Organization', name: 'Fernwood Group' } }, { '@type': 'Product', name: 'Oak table', brand: { '@type': 'Brand', name: 'Oakly' } }] };
    const html = `<head><meta property="og:site_name" content="Fernwood"><meta property="og:title" content="Tables"><script type="application/ld+json">${JSON.stringify(data)}</script><script type="application/ld+json">{ broken</script></head>`;
    expect(readHtml(html).names).toEqual(['Fernwood', 'Fernwood & Sons', 'Fernwood Group']);
  });

  it('comes through broken and endless pages quickly', () => {
    const began = performance.now();
    for (const html of ['<', '<p', '<a href="', '<!--', '<script>', '5 < 6', '<p>a</p', '<'.repeat(200_000), '<a '.repeat(100_000), '<svg>'.repeat(100_000), '<!-'.repeat(100_000), `<p ${'a '.repeat(200_000)}`, `<a ${' '.repeat(200_000)}>`, '<p>&'.repeat(100_000)]) readHtml(html);
    expect(performance.now() - began).toBeLessThan(4000);
    expect(blocksOf('<p>5 < 6 and free')).toEqual(['5 < 6 and free']);
  });

  it('keeps a line once that is written twice, for the eye and for the ear', () => {
    const twice = (ear, eye) => readHtml(`<h2><span>${ear}</span><span aria-hidden="true">${eye}</span></h2>`).blocks;
    expect(twice('Students save 50% on lamps Has footnote 1', 'Students save 50% on lamps¹')).toEqual(['Students save 50% on lamps¹']);
    expect(twice('Students save 50% on lamps', 'Students save 50% on books and chairs')).toEqual(['Students save 50% on lamps Students save 50% on books and chairs']);
  });

  it('knows which text is the main heading', () => {
    const { blocks, head } = readHtml('<p>Menu</p><h1></h1><h1>Student<div>Discount</div></h1><p>Save 20%</p><h1>Later</h1>');
    expect(blocks.slice(head.from, head.to)).toEqual(['Student', 'Discount']);
    expect(readHtml('<p>Menu</p>').head).toBe(null);
  });
});
