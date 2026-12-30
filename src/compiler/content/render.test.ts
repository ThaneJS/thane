/** What a build makes of a text (scan.ts, render.ts, highlight.ts): the page's HTML, and the Markdown for a reader */
import { describe, expect, test } from 'bun:test';
import { highlighted } from './highlight.js';
import {
  calloutProblems,
  componentEditsFor,
  leadingTitle,
  markdownOf,
  plainHtml,
  render,
  withElements,
  type Body,
} from './render.js';
import { scan } from './scan.js';

const rendered = (text: string, sizes = new Map<string, { width: number; height: number }>()) =>
  render(text, 0, scan(text, 0), { edits: [], sizes });
const html = (text: string): string => rendered(text).body.html;
const problems = (text: string): string[] => scan(text, 0).problems.map(({ message }) => message);

describe('a text as HTML', () => {
  test('Markdown with tables, task lists, struck text and bare addresses', () => {
    expect(html('A **b** _c_ ~~d~~ `e`')).toBe('<p>A <strong>b</strong> <em>c</em> <del>d</del> <code>e</code></p>');
    expect(html('| a |\n| - |\n| b |')).toContain('<td>b</td>');
    expect(html('- [x] done')).toContain('checked');
    expect(html('See https://thanejs.dev now')).toContain('<a href="https://thanejs.dev">');
  });

  test('a heading has an id of its text, a second one a number, and one that is given stays', () => {
    const { body, headings, ids } = rendered('## First *steps*!\n\n## First steps\n\n### Über uns {#about}\n');
    expect(headings).toEqual([
      { id: 'first-steps', text: 'First steps!', level: 2 },
      { id: 'first-steps-1', text: 'First steps', level: 2 },
      { id: 'about', text: 'Über uns', level: 3 },
    ]);
    expect(body.html).toContain('<h3 id="about">Über uns</h3>');
    expect([...ids]).toEqual(['first-steps', 'first-steps-1', 'about']);
  });

  test('code is coloured, with its title and its marked lines', () => {
    const page = html('```ts title="src/a.ts" {2}\nconst a = 1;\nconst b = 2;\n```');
    expect(page).toStartWith('<figure class="code"><figcaption>src/a.ts</figcaption><pre tabindex="0">');
    expect(page).toContain('<code class="language-ts"><span class="code-k">const </span>a = ');
    expect(page).toMatch(/<mark>.*b = .*<\/mark>/);
    expect(html('```\n<b>\n```')).toContain('&lt;b&gt;');
  });

  test('a note', () => {
    const page = html('> [!WARNING]\n> Hot **water**.');
    expect(page).toContain('<div class="callout callout-warning" role="note">');
    expect(page).toContain('<p class="callout-title">Warning</p>');
    expect(page).toContain('<p>Hot <strong>water</strong>.</p>');
    expect(html('> plain')).toContain('<blockquote>');
    expect(calloutProblems(scan('> [!HINT]\n> x', 0))).toHaveLength(1);
    expect(calloutProblems(scan('```\n> [!HINT]\n```', 0))).toEqual([]);
  });

  test('an image has the size of its file, and all but the first wait until they are near', () => {
    const page = rendered('![a](/a.png)\n\n![b](/b.png)', new Map([['/a.png', { width: 4, height: 3 }]])).body.html;
    expect(page).toContain('<img src="/a.png" alt="a" width="4" height="3"');
    expect(page.match(/loading="lazy"/g)).toHaveLength(1);
    expect(page).toMatch(/src="\/b\.png"[^>]*loading="lazy"/);
  });

  test('the Markdown of a text has its code as it is written, and no gap where a comment was', () => {
    const copy = (text: string): string => markdownOf(text, 0, scan(text, 0), []);
    const code = '```py\nimport os\n\n\n<!-- no comment -->\nprint(1)\n```';
    expect(copy(`<!-- a -->\n\n${code}\n\n<!-- b -->\n<!-- c\nd -->\n\n  Last.`)).toBe(`${code}\n\n  Last.`);
    expect(copy('One.\n<!-- a -->\nTwo <!-- b -->words.')).toBe('One.\n\nTwo words.');
  });

  test('a comment is not in the page, nor in the Markdown', () => {
    const text = 'One.\n\n<!-- for me -->\n\nTwo.\n';
    expect(html(text)).not.toContain('for me');
    expect(markdownOf(text, 0, scan(text, 0), [])).toBe('One.\n\nTwo.');
    expect(html('```html\n<!-- code -->\n```')).toContain('&lt;!-- code --&gt;');
  });

  test('the title of a text that starts with one', () => {
    const titleOf = (text: string) => leadingTitle(text, scan(text, 0), 0)?.title;
    expect(titleOf('# The `end` & *more*\n\nText.')).toBe('The end & more');
    expect(titleOf('Title\n=====\n\nText.')).toBe('Title');
    expect(titleOf('Text.\n\n# Later')).toBeUndefined();
    expect(titleOf('## Second')).toBeUndefined();
  });
});

describe('components in a text', () => {
  const parts = (text: string) => rendered(text).body.parts;

  test('their props: texts, JSON in braces, and true for one without a value', () => {
    expect(parts('<Chart year={2026} title="A &amp; b" points={[1, {"a": 2}]} open />')).toEqual([
      ['Chart', { year: 2026, title: 'A & b', points: [1, { a: 2 }], open: true }],
    ]);
  });

  test('on a line of its own it is a part of its own, in a line it is in the paragraph', () => {
    expect(html('<Chart />')).toBe('<Chart data-thane-part></Chart>');
    expect(html('Costs <Price /> now.')).toBe('<p>Costs <Price data-thane-part></Price> now.</p>');
    expect(html('- <Price />')).toContain('<li>\n<Price data-thane-part></Price>\n</li>');
  });

  test('what is between the tags is a text of its own, and a part of the page’s contents', () => {
    const { body, headings } = rendered('<Box>\n\n## In it\n\n<Price a={1} />\n\n</Box>\n\n## After\n');
    expect(body.parts).toEqual([
      ['Box', {}, { html: expect.stringContaining('<h2 id="in-it">In it</h2>'), parts: [['Price', { a: 1 }]] }],
    ]);
    expect(headings.map(({ text }) => text)).toEqual(['In it', 'After']);
  });

  test('the name of a component is one element in the page, and a reader without scripts gets its text', () => {
    const { body } = rendered('<Box>\n\nInside.\n\n</Box>\n\nCosts <Price />.');
    const named: Body = withElements(body, (name) => `x-${name.toLowerCase()}`);
    expect(named.html).toContain('<x-box data-thane-part></x-box>');
    expect(plainHtml(body)).toContain('<p>Inside.</p>');
    expect(plainHtml(body)).not.toContain('data-thane-part');
  });

  test('in the Markdown of a text, each is what the page shows of it', () => {
    const copy = (text: string, ...shown: string[]): string => {
      const found = scan(text, 0);
      return markdownOf(text, 0, found, componentEditsFor(text, found, shown));
    };
    // One in a line is a part of the sentence
    expect(copy('Costs <Price /> now, or <Price old /> then.', '£3\n\nin all', '£4')).toBe(
      'Costs £3 in all now, or £4 then.',
    );
    // One on its own lines stands apart, in the quote or the list that it is in
    expect(copy('Above.\n<Chart />\nBelow.', '| a |\n| - |')).toBe('Above.\n\n| a |\n| - |\n\nBelow.');
    expect(copy('> One.\n>\n> <Chart />', 'a\n\nb')).toBe('> One.\n>\n> a\n> \n> b');
    // With all between its tags, and the components in it
    expect(copy('<Box>\n\nText with <Price />.\n\n</Box>\n\nAfter.', 'The box.')).toBe('The box.\n\nAfter.');
    // One that shows nothing to read keeps its name, and so do all where the page has another number of them
    expect(copy('<Game />\n\n<Chart />', '', 'A chart.')).toBe('<Game />\n\nA chart.');
    expect(copy('<Game />\n\n<Chart />', 'A chart.')).toBe('<Game />\n\n<Chart />');
  });

  test('a tag in code, with a backslash, or of HTML is no component', () => {
    for (const text of ['`<Chart />`', '```\n<Chart>\n```', '    <Chart>\n', '\\<Chart>', '<div>\n<b>x</b>\n</div>']) {
      expect(scan(text, 0).components).toEqual([]);
      expect(problems(text)).toEqual([]);
    }
  });

  test('what cannot be read is said', () => {
    expect(problems('<Chart year=2026 />')[0]).toContain('neither quotes nor braces');
    expect(problems('<Chart year={now()} />')[0]).toContain('no code runs in a text');
    expect(problems('<Chart>')[0]).toContain('never closed');
    expect(problems('</Chart>')[0]).toContain('closes no tag');
    expect(problems('<Box>\n\nx\n\n</Chart>')[0]).toContain('`<Box>` is open here');
    expect(problems('Text <Box>\n\na\n\n</Box>')[0]).toContain('more than one paragraph');
  });
});

describe('what a page would not show as it was meant', () => {
  test('a block of code without an end, a footnote, and a script', () => {
    expect(problems('```ts\nx')).toHaveLength(1);
    expect(problems('Text[^1]')).toHaveLength(1);
    expect(problems('<script src="/a.js"></script>')).toHaveLength(1);
    expect(problems('````\n```ts\n````\n\n`[^1]` and `<script>`')).toEqual([]);
  });
});

describe('the addresses in a text', () => {
  const addresses = (text: string) =>
    scan(text, 0).addresses.map(({ address, image }) => (image ? `!${address}` : address));

  test('of links, images, references and tags', () => {
    expect(addresses('[a](b.md "T") ![c](d.png) [e](<f g.md>) [h](i_(j).md)')).toEqual([
      'b.md',
      '!d.png',
      'f g.md',
      'i_(j).md',
    ]);
    expect(addresses('[a][b]\n\n[b]: ./c.md')).toEqual(['./c.md']);
    expect(addresses('<a href="/x">y</a> <img src=\'/z.png\' alt="">')).toEqual(['/x', '!/z.png']);
    expect(addresses('[![logo](a.png)](b.md)')).toEqual(['!a.png', 'b.md']);
    expect(addresses('[none]()')).toEqual(['']);
  });

  test('none in code, in a comment, or where there is no link', () => {
    expect(addresses('`[a](b)` <!-- [c](d) --> f(x)[0](y) \\[e](g)')).not.toContain('b');
    expect(addresses('```\n[a](b)\n```')).toEqual([]);
    expect(addresses('\\[e](g)')).toEqual([]);
  });
});

describe('the colours of code', () => {
  test('every sign of the code is in the page, whatever the language', () => {
    const sources: Record<string, string> = {
      'ts': 'const a = `x ${b < 1 ? "y" : /z\\/[/]/g} w`; // end\n/* open',
      'html': '<p class="a" @click=${go}>x &amp; y</p><!-- c -->',
      'css': '@media (width > 1px) { .a:hover { color: #fff; } }',
      'json': '{ "a": [1, true, null, "b\\"c"] }',
      'sh': '# comment\nbun add thane --exact "$HOME"',
      'diff': '+ const a = 1;\n- const b = 2;\n  same',
      'unknown-language': 'a < b && c > d',
    };
    for (const [language, code] of Object.entries(sources)) {
      const text = highlighted(code, language, new Set())
        .replace(/<\/?(?:span|mark)[^>]*>/g, '')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&quot;', '"')
        .replaceAll('&amp;', '&');
      expect(text).toBe(code);
    }
  });
});
