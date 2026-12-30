/** The texts of an app in a build of it: which files it writes, for whom, and what it says when something is wrong */
import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runBuild } from '../cli/build.js';
import { runCheck } from '../cli/check.js';
import type { BuildConfig } from '../cli/types.js';
import {
  PROD_BUILD,
  createTempProject,
  createTestBuildConfig,
  removeTempProject,
  type TempProject,
} from '../testing/build-project.js';

const MAIN = `import { mount } from 'thane';
import Routes from './routes.js';
mount(Routes, { target: document.getElementById('app')! });
`;

const page = (pattern: string, name: string, template = '<div>${data.body}</div>'): string =>
  `export const ${name} = definePage('${pattern}', loadArticle, ({ data }) => html\`${template}\`);\n`;

const PAGES = `import { definePage, html } from 'thane';
import { loadArticle } from 'thane/content';
${page('/', 'HomePage')}${page('/docs/:slug', 'DocPage')}${page('/members', 'MembersPage')}
export const LostPage = definePage('notFound', () => html\`<p>Lost</p>\`);
`;

const routes = (site = "{ meta: { siteUrl: 'https://x.example', titleTemplate: '%s | X' } }"): string =>
  `import { defineRoutes } from 'thane/router';
import { HomePage, DocPage, MembersPage, LostPage } from './pages.js';
export default defineRoutes({
  '/': { component: HomePage },
  '/docs/:slug': { component: DocPage },
  '/members': { component: MembersPage, canEnter: () => false },
  'notFound': { component: LostPage },
}, ${site});
`;

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"></svg>';

const FILES: Record<string, string> = {
  'src/pages.ts': PAGES,
  'src/routes.ts': routes(),
  'content/index.md': '# Home\n\nTo [one](docs/one.md).\n',
  'content/members.md': '# For members\n\nA secret.\n',
  'content/docs/one.md':
    '---\ntitle: One\ndescription: The first\nimage: ./a.svg\ndate: 2026-12-01\n---\n\n![A](./a.svg)\n\nTo [two](two.md#in-two), [members](/members).\n',
  'content/docs/two.md': '---\ntitle: Two\nrobots: noindex\n---\n\n## In two\n',
  'content/docs/three.md': '---\ntitle: Three\ndraft: true\n---\n\nNot yet.\n',
  'content/docs/a.svg': SVG,
};

const projects: TempProject[] = [];
afterAll(() => Promise.all(projects.map(removeTempProject)));

const projectOf = async (files: Record<string, string> = {}, main = MAIN): Promise<TempProject> => {
  const project = await createTempProject(main, { ...FILES, ...files });
  projects.push(project);
  return project;
};

/** Builds an app, and gives a reader of its output */
const build = async (files: Record<string, string> = {}, config: Partial<BuildConfig> = PROD_BUILD) => {
  const project = await projectOf(files);
  await runBuild(createTestBuildConfig(project, { publicInputDir: join(project.root, 'public'), ...config }));
  return {
    project,
    read: (name: string): string => readFileSync(join(project.outDir, name), 'utf8'),
    has: (name: string): boolean => existsSync(join(project.outDir, name)),
    names: (): string[] =>
      (readdirSync(project.outDir, { recursive: true }) as string[]).map((name) => name.replaceAll('\\', '/')),
  };
};

const found = async (files: Record<string, string> = {}): Promise<string[]> => {
  const project = await projectOf(files);
  const all = await runCheck(createTestBuildConfig(project, { strictTypeCheck: true }));
  return all.map(({ code, message }) => `${code} ${message}`);
};

describe('a production build', () => {
  test('writes a page, a file for the app and a Markdown copy of each text, but for a draft', async () => {
    const { read, has, names } = await build();
    expect(
      names()
        .filter((name) => name.endsWith('.json'))
        .sort(),
    ).toEqual([
      'content/lists/docs.json',
      'content/lists/index.json',
      'content/pages/docs/one.json',
      'content/pages/docs/two.json',
      'content/pages/index.json',
      'content/pages/members.json',
    ]);
    for (const name of ['docs/one/index.html', 'docs/two/index.html', 'docs/one.md', 'index.md']) {
      expect({ name, there: has(name) }).toEqual({ name, there: true });
    }
    expect(names().some((name) => name.includes('three'))).toBe(false);

    const one = read('docs/one/index.html');
    expect(one).toContain('<title>One | X</title>');
    expect(one).toContain('<link rel="alternate" type="text/markdown" href="https://x.example/docs/one.md">');
    expect(one).toContain('<link rel="preload" as="fetch" crossorigin href="/content/pages/docs/one.json">');
    expect(one).toMatch(
      /<meta property="og:image" content="https:\/\/x\.example\/content\/files\/a-[0-9a-f]{8}\.svg">/,
    );
    expect(one).toMatch(/<noscript><main><h1>One<\/h1>[\s\S]*<a href="\/docs\/two#in-two">two<\/a>[\s\S]*<\/noscript>/);
    expect(one).toMatch(/<img src="\/content\/files\/a-[0-9a-f]{8}\.svg" alt="A" width="20" height="10"/);
  }, 30_000);

  test('names what not everyone may see, or asks not to be found, in no list and gives it no copy', async () => {
    const { read, has } = await build();
    expect(has('members.md')).toBe(false);
    expect(has('docs/two.md')).toBe(false);
    for (const list of ['llms.txt', 'llms-full.txt', 'sitemap.xml', 'feed.xml']) {
      expect(read(list)).toContain('/docs/one');
      expect(read(list)).not.toMatch(/secret|members\.md|In two|x\.example\/docs\/two\b(?!#)/);
    }
    // A link leads to its page, as it has no copy
    expect(read('docs/one.md')).toContain('[two](https://x.example/docs/two#in-two)');
    expect(read('robots.txt')).toContain('Sitemap: https://x.example/sitemap.xml');
  }, 30_000);

  test('leaves the files that the app has itself', async () => {
    const { read } = await build({
      'public/llms.txt': 'mine',
      'public/robots.txt': 'mine too',
      'src/build.ts':
        "import { defineBuild } from 'thane/build';\nexport default defineBuild({ files: { '/feed.xml': 'my feed' }, pages: { '/docs/:slug': [{ slug: 'one' }, { slug: 'more' }] } });\n",
    });
    expect([read('llms.txt'), read('robots.txt'), read('feed.xml')]).toEqual(['mine', 'mine too', 'my feed']);
    // The pages of the build file, and one for each text
    expect(read('docs/more/index.html')).toContain('<!doctype html>');
    expect(read('docs/one/index.html')).toContain('<title>One | X</title>');
    expect(read('docs/two/index.html')).toContain('<title>Two | X</title>');
  }, 30_000);

  test('without an address of the site, its files start at the root, and there is no feed', async () => {
    const { read, has } = await build({ 'src/routes.ts': routes('{}') });
    expect(read('llms.txt')).toContain('- [One](/docs/one.md): The first');
    expect([has('feed.xml'), has('sitemap.xml'), has('robots.txt')]).toEqual([false, false, false]);
  }, 30_000);

  test('an app that does not import thane/content has none of it, whatever is in its folder', async () => {
    const project = await projectOf(
      { 'src/pages.ts': 'export {};\n', 'src/routes.ts': 'export {};\n', 'content/bad.md': 'No title.\n' },
      "import { defineComponent, html, mount } from 'thane';\nexport const App = defineComponent(() => html`<p>x</p>`);\nmount(App, { target: document.body });\n",
    );
    await runBuild(createTestBuildConfig(project, PROD_BUILD));
    const names = readdirSync(project.outDir);
    expect(names.filter((name) => !name.endsWith('.js'))).toEqual(['index.html']);
  }, 30_000);
});

describe('the texts of the build file', () => {
  const BUILD = (texts: string): Record<string, string> => ({
    'src/build.ts': `import { defineBuild, filesIn } from 'thane/build';\nexport default defineBuild({ texts: { ${texts} } });\n`,
  });
  const MADE = "'docs/made.md': '---\\ntitle: Made\\ndate: 2026-02-03\\n---\\n\\n[One](one.md)\\n'";

  test('are texts like any other: pages, links to and from them, copies, lists', async () => {
    const { read, has } = await build({ ...BUILD(MADE), 'content/docs/to.md': '# To\n\n[Made](made.md)\n' });
    expect(read('docs/made/index.html')).toContain('<title>Made | X</title>');
    expect(read('docs/made/index.html')).toContain('<a href="/docs/one">One</a>');
    expect(read('docs/to/index.html')).toContain('<a href="/docs/made">Made</a>');
    expect(has('docs/made.md')).toBe(true);
    expect(read('llms.txt')).toContain('/docs/made.md)');
    expect(read('content/lists/docs.json')).toContain('"title":"Made"');
  }, 60_000);

  test('one takes the place of the file it was made from, and what is wrong is said at the line of that file', async () => {
    const texts =
      "...Object.fromEntries(filesIn('content/docs/one.md').map(({ text }) => ['docs/one.md', text.replace('First.', 'More.\\n\\nEven more.\\n')]))";
    const app = { ...BUILD(texts), 'content/docs/one.md': '---\ntitle: One\n---\n\nFirst.\n\n[Gone](gone.md)\n' };
    const project = await projectOf(app);
    const all = await runCheck(createTestBuildConfig(project, { strictTypeCheck: true }));
    expect(all.map(({ code, line, column }) => [code, line, column])).toEqual([['THANE442', 7, 8]]);
    const { read } = await build({ ...app, 'content/docs/one.md': '---\ntitle: One\n---\n\nFirst.\n' });
    expect(read('docs/one/index.html')).toContain('Even more.');
  }, 60_000);

  test('have the fields that a page reads', async () => {
    const template = '<p>${data.level.toFixed()}</p><p>${data.extra.length}</p>';
    const pages = PAGES.replace(page('/docs/:slug', 'DocPage'), page('/docs/:slug', 'DocPage', template));
    const [first, ...rest] = await found({
      ...BUILD(
        "'docs/one.md': '---\\ntitle: One\\nlevel: 1\\n---\\n\\n## In two\\n', 'docs/two.md': '---\\ntitle: Two\\nlevel: 2\\nextra: more\\n---\\n\\n## In two\\n', 'docs/three.md': '---\\ntitle: Three\\nlevel: 3\\n---\\n'",
      ),
      'src/pages.ts': pages,
    });
    expect(first).toBe("TS18048 'data.extra' is possibly 'undefined'.");
    expect(rest).toEqual([]);
  }, 60_000);

  test('a link leads to a file that the build writes, and to no other', async () => {
    const links = [
      '/feed.xml',
      '/robots.txt',
      '/sitemap.xml',
      '/llms.txt',
      '/docs/one.md',
      '/index.md',
      '/data.json',
      '/apps/one/',
      '/none.json',
      '/apps/two/',
      '/members.md',
    ];
    const text = `# To\n\n${links.map((link) => `[A](${link})`).join(' ')}\n`;
    const app = {
      'content/docs/to.md': text,
      'src/build.ts':
        "import { defineBuild } from 'thane/build';\nexport default defineBuild({ files: { '/data.json': '{}', '/apps/one/index.html': '<p>One</p>' } });\n",
    };
    expect((await found(app)).map((one) => /`([^`]*)`/.exec(one)![1])).toEqual([
      '/none.json',
      '/apps/two/',
      '/members.md',
    ]);
    // An app without an address of its own has no feed, sitemap or robots.txt
    const { 'content/docs/to.md': own } = app;
    expect(await found({ 'content/docs/to.md': own, 'src/routes.ts': routes('{}') })).toHaveLength(8);
  }, 60_000);

  test('are known to a check, with their fields', async () => {
    const template = '<p>${data.date.length}</p>';
    const pages = PAGES.replace(page('/docs/:slug', 'DocPage'), page('/docs/:slug', 'DocPage', template));
    expect((await found({ ...BUILD(MADE), 'src/pages.ts': pages })).join()).toContain(
      "'data.date' is possibly 'undefined'",
    );
    expect(await found({ ...BUILD(MADE), 'content/docs/to.md': '# To\n\n[Made](made.md)\n' })).toEqual([]);
  }, 60_000);

  test('when it throws, that is said once, at its line, and no link to a text of it is called wrong', async () => {
    const app = {
      ...BUILD("'docs/made.md': filesIn('nothing/*.md')[0]!.text"),
      'content/docs/to.md': '# To\n\n[Made](made.md)\n',
    };
    const project = await projectOf(app);
    const all = await runCheck(createTestBuildConfig(project, { strictTypeCheck: true }));
    expect(all.map(({ code, line }) => [code, line])).toEqual([['BUILD', 2]]);
    expect(all[0]!.file).toEndWith('src/build.ts');
    expect(all[0]!.message).toContain("src/build.ts threw an error: filesIn('nothing/*.md') found no file in");

    const printed = spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await expect(build(app)).rejects.toThrow();
      const said = printed.mock.calls.join('\n');
      expect(said.split('src/build.ts threw an error, which is printed above.')).toHaveLength(2);
      expect(said).toContain('Build failed with 1 error.');
    } finally {
      printed.mockRestore();
    }
  }, 60_000);

  test('a check runs the build file for its texts alone', async () => {
    const written = join(tmpdir(), `thane-ran-${process.pid}`);
    const run = (texts: string): Record<string, string> => ({
      'src/build.ts': `import { writeFileSync } from 'node:fs';\nimport { defineBuild } from 'thane/build';\nwriteFileSync(${JSON.stringify(written)}, '');\nexport default defineBuild({ ${texts} });\n`,
      'src/node.d.ts': "declare module 'node:fs' { export const writeFileSync: (file: string, text: string) => void }",
    });
    try {
      expect(await found(run(''))).toEqual([]);
      expect(existsSync(written)).toBe(false);
      expect(await found(run(`texts: { ${MADE} }`))).toEqual([]);
      expect(existsSync(written)).toBe(true);
    } finally {
      rmSync(written, { force: true });
    }
  }, 60_000);

  test.each([
    ["'/docs/a.md': '# A'", "texts['/docs/a.md'] is no file of the content folder: name it as 'docs/start.md'."],
    ["'docs/../a.md': '# A'", "texts['docs/../a.md'] is no file of the content folder"],
    ["'docs/a.md': { text: 'A' } as never", "texts['docs/a.md'] is an object: a text is its Markdown."],
  ])(
    '%s is refused',
    async (texts, message) => {
      expect((await found(BUILD(texts))).join()).toContain(message);
    },
    60_000,
  );
});

describe('a check', () => {
  test('finds nothing wrong in the app', async () => {
    expect(await found()).toEqual([]);
  }, 30_000);

  test('knows the fields of each route’s texts, and which of them every text has', async () => {
    const template = '<p>${data.date.length}</p><p>${data.title.length}</p><p>${data.nothing}</p>';
    const messages = await found({
      'src/pages.ts': PAGES.replace(page('/docs/:slug', 'DocPage'), page('/docs/:slug', 'DocPage', template)),
    });
    expect(messages).toHaveLength(2);
    expect(messages[0]).toBe("TS18048 'data.date' is possibly 'undefined'.");
    expect(messages[1]).toStartWith("TS2339 Property 'nothing' does not exist");
  }, 30_000);

  test('refuses a folder that no text is in', async () => {
    const list = "import { listArticles } from 'thane/content';\nexport const all = () => listArticles('/dosc');\n";
    const messages = await found({ 'src/pages.ts': PAGES + "export { all } from './list.js';\n", 'src/list.ts': list });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('"/dosc"');
  }, 30_000);

  test('takes one route for a whole tree of folders', async () => {
    const more = {
      'content/docs/index.md': '# All\n\n[Deep](guide/deep.md)\n',
      'content/docs/guide/deep.md': '---\ntitle: Deep\nlevel: 3\n---\n\n[Up](../one.md), [All](../index.md)\n',
    };
    const table = routes('{}').replaceAll('/docs/:slug', '/docs/*');
    const pages = PAGES.replaceAll('/docs/:slug', '/docs/*');
    expect(await found({ ...more, 'src/routes.ts': table, 'src/pages.ts': pages })).toEqual([]);
    const { has, read } = await build({ ...more, 'src/routes.ts': table, 'src/pages.ts': pages });
    expect(
      ['docs/index.html', 'docs/guide/deep/index.html', 'docs/one/index.html'].filter((file) => !has(file)),
    ).toEqual([]);
    expect(read('docs/guide/deep/index.html')).toContain('<a href="/docs/one">Up</a>, <a href="/docs">All</a>');
  }, 60_000);

  test('takes one route for all of them, and a page of its own for a route that says more', async () => {
    const more = {
      'content/about.md': '---\ntitle: About\n---\n\n[Up](index.md), [one](docs/one.md), [data](/data.json)\n',
      'src/build.ts':
        "import { defineBuild } from 'thane/build';\nexport default defineBuild({ files: { '/data.json': '{}' } });\n",
      'src/pages.ts': PAGES.replace(page('/', 'HomePage'), page('/*', 'HomePage')),
      'src/routes.ts': routes().replace("'/': {", "'/*': {"),
    };
    expect(await found(more)).toEqual([]);
    const { read } = await build(more);
    expect(read('index.html')).toContain('<a href="/docs/one">one</a>');
    expect(read('about/index.html')).toContain('<title>About | X</title>');
    expect(read('docs/one/index.html')).toContain('<title>One | X</title>');
    expect(await found({ ...more, 'content/about.md': '# About\n\n[Gone](/gone)\n' })).toEqual([
      'THANE442 The link to `/gone` goes nowhere: no text has that address.',
    ]);
  }, 60_000);

  test('says which route a text needs', async () => {
    const messages = await found({ 'content/blog/first.md': '# First\n' });
    expect(messages).toEqual([
      'THANE441 No route of the app has the address `/blog/first`, so nothing shows this text.',
    ]);
  }, 30_000);
});
