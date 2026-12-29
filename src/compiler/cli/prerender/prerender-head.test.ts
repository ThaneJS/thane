/**
 * The head of a page that `thane build --prerender` writes: the one it has with the app on it. What `setMeta()` gives
 * is in no route table, and a program that runs no scripts (a link preview, some crawlers) reads the file alone.
 */
import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runBuild } from '../build.js';
import { findBrowser } from './browser.js';
import {
  PROD_BUILD,
  createTempProject,
  createTestBuildConfig,
  readBuiltJs,
  removeTempProject,
} from '../../testing/build-project.js';

const MAIN = `import { mount } from 'thane';
import Routes from './routes.js';
mount(Routes);
`;

const page = (pattern: string, name: string, head: string): string => `
export const ${name} = definePage('${pattern}', () => {
  ${head}
  return { template: html\`<h1>${name}</h1>\` };
});`;

/** Builds the app with --prerender, and gives the head of each page by its file */
const build = async (
  sources: Record<string, string>,
  read: (heads: (file: string) => Promise<string>, js: string) => Promise<void>,
): Promise<void> => {
  const project = await createTempProject(MAIN, sources);
  try {
    const publicInputDir = join(project.root, 'public');
    await runBuild(createTestBuildConfig(project, { ...PROD_BUILD, prerender: true, publicInputDir }));
    await read(
      async (file) => {
        const html = await readFile(join(project.outDir, file), 'utf8');
        expect(html).toContain('thane-prerender');
        return html.slice(html.indexOf('<head>'), html.indexOf('</head>'));
      },
      await readBuiltJs(project.outDir),
    );
  } finally {
    await removeTempProject(project);
  }
};

const times = (text: string, part: string | RegExp): number => text.split(part).length - 1;

describe.skipIf(!findBrowser())('the head of a prerendered page', () => {
  test('is the one the app gives it: setMeta(), with and without loaded data, and a head that a function makes', async () => {
    await build(
      {
        'public/tea.json': '{ "name": "Assam $& <new>", "note": "A strong tea" }',
        'src/pages.ts': `import { definePage, html } from 'thane';
import { setMeta } from 'thane/router';
export const Tea = definePage(
  '/tea',
  async (_route, signal) => (await (await fetch('/tea.json', { signal })).json()) as { name: string; note: string },
  ({ data }) => {
    setMeta({ title: data.name, description: data.note, jsonLd: { name: data.name }, author: 'Ada' });
    return { template: html\`<h1>\${data.name}</h1>\` };
  },
);
${page('/plain', 'Plain', "setMeta({ title: 'Set by the page' });")}
${page('/computed', 'Computed', '')}
${page('/open', 'Open', 'setMeta({ robots: undefined, canonical: false });')}
${page('/', 'Home', '')}
${page('notFound', 'Missing', '')}
`,
        'src/routes.ts': `import { defineRoutes, metaName } from 'thane/router';
import { Computed, Home, Missing, Open, Plain, Tea } from './pages.js';
export default defineRoutes(
  {
    '/': { component: Home, meta: { title: 'Home', description: 'The table says so' } },
    '/tea': { component: Tea, meta: { title: 'Tea', description: 'Of the table' } },
    '/plain': { component: Plain, meta: { title: 'Plain' } },
    '/computed': { component: Computed, meta: ({ path }) => ({ title: 'At ' + path }) },
    '/open': { component: Open, meta: { title: 'Open', robots: 'noindex' } },
    'notFound': { component: Missing },
  },
  {
    meta: { siteUrl: 'https://example.com', titleTemplate: '%s | Teas' },
    customMeta: { author: metaName('author') },
  },
);
`,
      },
      async (head) => {
        const tea = await head('tea/index.html');
        expect(tea).toContain('<title>Assam $&amp; &lt;new&gt; | Teas</title>');
        expect(tea).toContain('<meta name="description" content="A strong tea">');
        expect(tea).toContain('<meta property="og:title" content="Assam $&amp; &lt;new&gt; | Teas">');
        expect(tea).toContain('<link rel="canonical" href="https://example.com/tea">');
        expect(tea).toContain('<meta name="author" content="Ada">');
        expect(tea).toContain('{"name":"Assam $& \\u003cnew>"}</script>');
        // Each once: what the table gave is replaced
        for (const part of ['<title>', 'name="description"', 'rel="canonical"', 'og:title']) {
          expect([part, times(tea, part)]).toEqual([part, 1]);
        }
        expect(tea).not.toContain('Of the table');

        expect(await head('plain/index.html')).toContain('<title>Set by the page | Teas</title>');
        expect(await head('computed/index.html')).toContain('<title>At /computed | Teas</title>');
        const home = await head('index.html');
        expect(home).toContain('<title>Home | Teas</title>');
        expect(home).toContain('content="The table says so"');

        // What the page takes away is not in its file either
        const open = await head('open/index.html');
        expect(open).toContain('<title>Open | Teas</title>');
        expect(open).not.toContain('robots');
        expect(open).not.toContain('canonical');
      },
    );
  }, 60_000);

  test('of an app with nothing but titles: the title that the page has, and no head support in its script', async () => {
    await build(
      {
        'src/pages.ts': `import { definePage, html } from 'thane';
${page('/', 'Home', "document.title = 'By hand';")}
${page('/about', 'About', '')}
${page('notFound', 'Missing', '')}
`,
        'src/routes.ts': `import { defineRoutes } from 'thane/router';
import { About, Home, Missing } from './pages.js';
export default defineRoutes({
  '/': { component: Home, meta: { title: 'Home' } },
  '/about': { component: About, meta: { title: 'About' } },
  'notFound': { component: Missing },
});
`,
      },
      async (head, js) => {
        expect(await head('index.html')).toContain('<title>By hand</title>');
        expect(await head('about/index.html')).toContain('<title>About</title>');
        expect(js).not.toContain('og:');
        expect(js).not.toContain('thaneHead');
      },
    );
  }, 60_000);
});
