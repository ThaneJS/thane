/**
 * An app whose texts are wrong in every way a build reports (THANE440 to THANE444): the texts, by their name in the
 * content folder, and the app around them.
 */

const front = (fields: string, text = 'Text.\n'): string => `---\ntitle: T\n${fields}\n---\n\n${text}`;
const LONG = 'a-very-long-name-for-one-that-is-wrong';

export const WRONG_TEXTS: Readonly<Record<string, string>> = {
  'index.md': '# Home\n',
  'docs/right.md': '---\ntitle: Right\n---\n\n## Install\n',
  // THANE440
  'docs/open-front.md': '---\ntitle: T\n\nText.\n',
  'docs/yaml.md': '---\ntitle: A: b\n---\n\nText.\n',
  'docs/no-fields.md': '---\njust words\n---\n\n# T\n',
  'docs/taken.md': front('path: /x'),
  'docs/kinds.md': front(`date: ${'yesterday, '.repeat(8)}\norder: first\ndraft: maybe\nauthor: [a]`),
  'docs/near.md': front('descripton: x'),
  'docs/untitled.md': 'Text.\n',
  'docs/two-titles.md': '---\ntitle: One\n---\n\n# Two\n',
  // THANE441
  'docs.md': '# Docs\n',
  'docs/index.md': '# Docs\n',
  'orphan.md': '# T\n',
  [`${LONG}/${LONG}.md`]: '# T\n',
  // THANE442
  'docs/links.md': front(
    'image: ./gone.png',
    [
      `[a](${LONG}/${LONG}.md) [b](right) [c](/docs/Right) [d](/docs/rigth) [e](/nowhere-at-all) [f]() [g](draft.md)`,
      '[h](right.md#instal) [i](#no-such-heading-in-this-text) ![j](gone.png) ![k](/gone.png) [l](/gone.pdf)',
      '[m](../../../outside.md) ![n](../../../outside.png)',
    ].join('\n'),
  ),
  'docs/draft.md': front('draft: true'),
  // THANE443
  'docs/fence.md': '# T\n\n```ts\nconst a = 1;\n',
  'docs/tags.md': front('', '<Chart year=2026 />\n'),
  'docs/code.md': front('', '<Chart year={new Date().getFullYear() + new Date().getMonth()} />\n'),
  'docs/unread.md': front('', '<Chart year={2026} ?>\n'),
  'docs/beside.md': front('', 'Text <Box title="a">\n\nOne.\n\nTwo.\n\n</Box> more\n'),
  'docs/closes.md': front('', '<Box title="a">\n\nOne.\n\n</Chart>\n\n</Box>\n\n</Box>\n'),
  'docs/closes-none.md': front('', 'One.\n\n</Box>\n'),
  'docs/unclosed.md': front('', '<Box title="a">\n\nOne.\n'),
  'docs/footnote.md': front('', 'Text[^1].\n\n[^1]: A note.\n'),
  'docs/script.md': front('', '<script>alert(1)</script>\n'),
  'docs/note.md': front('', '> [!HINT]\n> Text.\n'),
  // THANE444
  'docs/names.md': front('', '<Charts year={1} />\n\n<SomethingElse />\n\n<HomePage />\n\n<Hidden />\n\n<Twice />\n'),
  'docs/props.md': front('', '<Chart year="2026" />\n\n<Chart />\n\n<Chart year={1}>\n\nText.\n\n</Chart>\n'),
};

const component = (name: string, props = ''): string =>
  `export const ${name} = defineComponent${props}(${props ? '({ props }) ' : '() '}=> html\`<p>${props ? '${props.year}' : ''}</p>\`);\n`;

/** The app that shows them: `src/main.ts`, and its other files */
export const WRONG_TEXTS_APP: Readonly<Record<string, string>> = {
  'src/main.ts': `import { mount } from 'thane';\nimport Routes from './routes.js';\nmount(Routes, { target: document.body });\n`,
  'src/routes.ts': `import { defineRoutes } from 'thane/router';
import { HomePage, DocsPage, DocPage, LostPage } from './pages.js';
export default defineRoutes({
  '/': { component: HomePage },
  '/docs': { component: DocsPage },
  '/docs/:slug': { component: DocPage },
  'notFound': { component: LostPage },
});
`,
  'src/pages.ts': `import { definePage, html } from 'thane';
import { loadArticle } from 'thane/content';
export const HomePage = definePage('/', loadArticle, ({ data }) => html\`<div>\${data.body}</div>\`);
export const DocsPage = definePage('/docs', loadArticle, ({ data }) => html\`<div>\${data.body}</div>\`);
export const LostPage = definePage('notFound', () => html\`<p></p>\`);
export const DocPage = definePage('/docs/:slug', loadArticle, ({ data }) => html\`<div>\${data.body}</div>\`);
`,
  'src/components.ts': `import { defineComponent, html, type Fragment } from 'thane';
${component('Chart', '<{ year: number }>')}
export const Box = defineComponent<{ title: string; children: Fragment }>(({ props }) => html\`<div>\${props.children}</div>\`);
const Hidden = defineComponent(() => html\`<p></p>\`);
export const Shown = defineComponent(() => html\`<div>\${Hidden()}</div>\`);
${component('Twice')}`,
  'src/other.ts': `import { defineComponent, html } from 'thane';\n${component('Twice')}`,
};
