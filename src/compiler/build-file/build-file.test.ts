/**
 * An app's `src/build.ts` through a build: the pages of a route with parameters, the files it writes, what the types
 * and the build refuse, and a server that follows a change to what it was made from.
 */
import { describe, expect, spyOn, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createBundler } from '../bundler.js';
import { runBuild } from '../cli/build.js';
import { findBrowser } from '../cli/prerender/browser.js';
import type { BuildConfig } from '../cli/types.js';
import { DevServer } from '../plugins/post-build-processor/dev-server.js';
import { PostBuildPlugin } from '../plugins/post-build-processor/post-build-processor.js';
import {
  PROD_BUILD,
  createTempProject,
  createTestBuildConfig,
  readBuiltJs,
  removeTempProject,
  runTypeCheck,
  type TempProject,
} from '../testing/build-project.js';
import { createBuildContext, logger } from '../utils/index.js';

const MAIN = `import { mount } from 'thane';
import Routes from './routes.js';
mount(Routes);
`;

const PAGES = `import { definePage, html } from 'thane';
import { setMeta } from 'thane/router';
export const Home = definePage('/', () => html\`<h1>home</h1>\`);
export const Missing = definePage('notFound', () => html\`<h1>missing</h1>\`);
export const Doc = definePage(
  '/docs/:section/:slug',
  async ({ params }, signal) => {
    const address = \`/content/\${encodeURIComponent(params.section)}/\${encodeURIComponent(params.slug)}.json\`;
    return (await (await fetch(address, { signal })).json()) as { title: string; text: string };
  },
  ({ data }) => {
    setMeta({ title: data.title });
    return { template: html\`<article><h1>\${data.title}</h1><p>\${data.text}</p></article>\` };
  },
);
`;

const ROUTES = `import { defineRoutes } from 'thane/router';
import { Doc, Home, Missing } from './pages.js';
export default defineRoutes(
  {
    '/': { component: Home, meta: { title: 'Home' } },
    '/docs/:section/:slug': { component: Doc, meta: { title: 'Docs' } },
    'notFound': { component: Missing },
  },
  { meta: { siteUrl: 'https://example.com', titleTemplate: '%s | Site' } },
);
`;

const BUILD = `import { defineBuild } from 'thane/build';
import { articles } from './content/articles.js';

export default defineBuild({
  pages: { '/docs/:section/:slug': articles.map(({ section, slug }) => ({ section, slug })) },
  files: {
    ...Object.fromEntries(articles.map((one) => [\`/content/\${one.section}/\${one.slug}.json\`, JSON.stringify(one)])),
    '/feed.xml': \`<feed>\${articles.length}</feed>\`,
    '/dot.bin': new Uint8Array([0, 255, 10]),
  },
});
`;

const ARTICLES = `import { filesIn } from 'thane/build';
export const articles = filesIn('content/**/*.md').map(({ path, text }) => {
  const [, section, name] = path.split('/');
  const [title, body] = text.trim().split('\\n');
  return { section: section!, slug: name!.replace(/\\.md$/, ''), title: title!, text: body! };
});
`;

const APP: Record<string, string> = {
  'src/pages.ts': PAGES,
  'src/routes.ts': ROUTES,
  'src/build.ts': BUILD,
  'src/content/articles.ts': ARTICLES,
  'content/guide/start.md': 'First steps\nInstall it',
  'content/guide/c# & über.md': 'C sharp\nWith a sharp',
};

const withProject = async (
  files: Record<string, string>,
  run: (project: TempProject, read: (file: string) => Promise<string>) => Promise<void>,
): Promise<void> => {
  const project = await createTempProject(MAIN, files);
  try {
    await run(project, (file) => readFile(join(project.outDir, file), 'utf8'));
  } finally {
    await removeTempProject(project);
  }
};

const build = (project: TempProject, config: Partial<BuildConfig> = {}): Promise<void> =>
  runBuild(createTestBuildConfig(project, { ...PROD_BUILD, ...config }));

/** What a build that fails says: its error, and what it printed */
const failureOf = async (files: Record<string, string>): Promise<string> => {
  const printed: string[] = [];
  const error = spyOn(console, 'error').mockImplementation((...args) => void printed.push(args.join(' ')));
  try {
    await withProject({ ...APP, ...files }, async (project) => {
      await expect(build(project)).rejects.toThrow('Build failed');
      // Nothing was written that a host would serve: what is wrong is found first
      expect(existsSync(join(project.outDir, 'index.html'))).toBe(false);
    });
  } finally {
    error.mockRestore();
  }
  return printed.join('\n').replace(/\x1b\[\d+m/g, '');
};

describe('an app with a build file', () => {
  test('gets a page for each of its values and its files, and its script holds nothing of the build file', async () => {
    await withProject(APP, async (project, read) => {
      await build(project, { strictTypeCheck: true });
      const start = await read('docs/guide/start/index.html');
      expect(start).toContain('<title>Docs | Site</title>');
      expect(start).toContain('<link rel="canonical" href="https://example.com/docs/guide/start">');
      expect(await read('docs/guide/c# & über/index.html')).toContain(
        '<link rel="canonical" href="https://example.com/docs/guide/c%23%20%26%20%C3%BCber">',
      );
      expect(await read('feed.xml')).toBe('<feed>2</feed>');
      expect([...(await readFile(join(project.outDir, 'dot.bin')))]).toEqual([0, 255, 10]);
      expect(JSON.parse(await read('content/guide/start.json'))).toMatchObject({ title: 'First steps' });

      const js = await readBuiltJs(project.outDir);
      expect(js).not.toContain('Install it');
      expect(js).not.toContain('feed');
    });
  }, 30_000);

  test.skipIf(!findBrowser())(
    'with --prerender: each page holds what its route shows, from the files it wrote',
    async () => {
      await withProject(APP, async (project, read) => {
        await build(project, { prerender: true });
        const start = await read('docs/guide/start/index.html');
        expect(start).toContain('<title>First steps | Site</title>');
        expect(start).toContain('Install it');
        const sharp = await read('docs/guide/c# & über/index.html');
        expect(sharp).toContain('<title>C sharp | Site</title>');
        expect(sharp).toContain('With a sharp');
      });
    },
    60_000,
  );

  test('a build without --prod writes its files, and no pages', async () => {
    await withProject(APP, async (project, read) => {
      await runBuild(createTestBuildConfig(project));
      expect(await read('feed.xml')).toBe('<feed>2</feed>');
      expect(existsSync(join(project.outDir, 'docs'))).toBe(false);
    });
  }, 30_000);

  test('another module of the app that is called build.ts is not run', async () => {
    const warned = spyOn(logger, 'warn').mockImplementation(() => undefined);
    try {
      await withProject({ ...APP, 'src/build.ts': "throw new Error('run');\nexport const x = 1;" }, async (project) => {
        await build(project);
        expect(warned).not.toHaveBeenCalled();
      });
      // One that gives a build has forgotten the import, and would be left out without a word
      await withProject({ ...APP, 'src/build.ts': 'export default { pages: {} };' }, async (project) => {
        await build(project);
        expect(warned.mock.calls.map(([, message]) => message).join()).toContain(
          "src/build.ts is not run: a build file imports defineBuild from 'thane/build'.",
        );
      });
    } finally {
      warned.mockRestore();
    }
  }, 30_000);
});

describe('a mistake in a build file', () => {
  const typeErrors = async (source: string): Promise<string> => {
    let said = '';
    await withProject(
      { ...APP, 'src/build.ts': `import { defineBuild } from 'thane/build';\n${source}` },
      async (project) => {
        const printed: string[] = [];
        const saved = { log: console.log, warn: console.warn, error: console.error };
        console.log = console.warn = console.error = (...args: unknown[]) => void printed.push(args.join(' '));
        try {
          await runTypeCheck({ strict: true, projectRoot: project.root });
        } catch {
          said = printed.join('\n').replace(/\x1b\[\d+m/g, '');
        } finally {
          Object.assign(console, saved);
        }
      },
    );
    return said;
  };

  test('is a type error where it is written: a route that is not there, a parameter without a value, an object as a file', async () => {
    // One after the other: each takes the console
    const right = await typeErrors(
      "export default defineBuild({ pages: { '/docs/:section/:slug': [{ section: 'a', slug: 1 }] } });",
    );
    const route = await typeErrors("export default defineBuild({ pages: { '/doc/:slug': [{ slug: 'a' }] } });");
    const parameter = await typeErrors(
      "export default defineBuild({ pages: { '/docs/:section/:slug': [{ slug: 'a' }] } });",
    );
    const file = await typeErrors("export default defineBuild({ files: { '/a.json': { a: 1 } } });");
    expect(right).toBe('');
    expect(route).toMatch(/src\/build\.ts:2:\d+ - error TS2353: .*'\/doc\/:slug'/);
    expect(parameter).toMatch(/src\/build\.ts:2:\d+ - error TS2741: Property 'section' is missing/);
    expect(file).toMatch(/src\/build\.ts:2:\d+ - error TS/);
  }, 60_000);

  test('fails the build with what is wrong, also when the types are not checked', async () => {
    const file = (source: string) => ({
      'src/build.ts': `import { defineBuild, filesIn } from 'thane/build';\n${source}`,
    });
    const sources = [
      "export default defineBuild({ pages: { '/doc/:slug': [{ slug: 'a' }] } } as never);",
      "export default defineBuild({ pages: { '/docs/:section/:slug': [{ slug: 'a' }] } } as never);",
      "export default defineBuild({ files: { '/a.json': { a: 1 } } } as never);",
      "export default defineBuild({ files: { '/a.txt': fetch('data:,a') } } as never);",
      'export const build = defineBuild({});',
      "export default defineBuild({ files: { '/a.txt': filesIn('contents/*.md')[0]!.text } });",
      "export default defineBuild({ files: { '/index.html': '' } });",
      'process.exit(3);',
    ];
    // One after the other: each takes the console
    const said: string[] = [];
    for (const source of sources) said.push(await failureOf(file(source)));
    const expected = [
      "src/build.ts: pages['/doc/:slug'] is no route with parameters. The app has /docs/:section/:slug.",
      'src/build.ts: pages[\'/docs/:section/:slug\'] has the page {"slug":"a"}, and no value for "section".',
      "src/build.ts files['/a.json'] is an object: a file is its text (JSON.stringify makes one) or its bytes.",
      "src/build.ts files['/a.txt'] is a promise: await it: a file is its text or its bytes.",
      'src/build.ts has no build as its default export: write `export default defineBuild({ … })`.',
      'src/build.ts threw an error, which is printed above.',
      "src/build.ts: index.html is written twice: the page /, and files['/index.html'].",
      'src/build.ts ended with the code 3 before it said what to write.',
    ];
    for (const [index, text] of expected.entries()) expect(said[index]).toContain(text);
  }, 60_000);
});

describe('a server', () => {
  const until = async (read: () => Promise<string>, wanted: string): Promise<void> => {
    const end = Date.now() + 15_000;
    while (!(await read().catch(() => '')).includes(wanted) && Date.now() < end) await Bun.sleep(25);
    expect(await read()).toContain(wanted);
  };

  test('runs the build file again when a file it read, a module it imports, or itself changes', async () => {
    await withProject(APP, async (project, read) => {
      const plugin = PostBuildPlugin({
        ...createTestBuildConfig(project, { serve: true, port: 0 }),
        buildContext: await createBuildContext(project.root),
      });
      const bundler = createBundler({ entryPoints: [project.entryPath], outdir: project.outDir, plugins: [plugin] });
      const content = join(project.root, 'content');
      const feed = (): Promise<string> => read('feed.xml');
      const errors = spyOn(logger, 'error').mockImplementation(() => undefined);
      const printed = spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        await bundler.watch({ root: project.root, ignored: [project.outDir] });
        expect(await feed()).toBe('<feed>2</feed>');

        await writeFile(join(content, 'guide/start.md'), 'First steps\nChanged');
        await until(() => read('content/guide/start.json'), 'Changed');

        // A change to the app alone leaves the files: none is written again
        await writeFile(join(project.outDir, 'feed.xml'), 'left');
        await writeFile(join(project.srcDir, 'pages.ts'), PAGES.replace('home', 'front'));
        await until(() => readBuiltJs(project.outDir), 'front');
        await Bun.sleep(300);
        expect(await feed()).toBe('left');

        await writeFile(join(content, 'guide/next.md'), 'Next\nMore');
        await until(feed, '<feed>3</feed>');
        // A folder that is moved in and out
        await mkdir(join(project.root, 'later'));
        await writeFile(join(project.root, 'later/one.md'), 'One\nOf a folder');
        await rename(join(project.root, 'later'), join(content, 'later'));
        await until(feed, '<feed>4</feed>');
        await rm(join(content, 'later'), { recursive: true });
        await until(feed, '<feed>3</feed>');
        // The file of the page that is gone is gone too
        expect(existsSync(join(project.outDir, 'content/later/one.json'))).toBe(false);

        // What is wrong is said, and the server goes on with what it has until it is right
        await writeFile(
          join(project.srcDir, 'build.ts'),
          BUILD.replace('<feed>', '<feed>new ').replace('/feed', 'feed'),
        );
        const end = Date.now() + 15_000;
        while (errors.mock.calls.length === 0 && Date.now() < end) await Bun.sleep(25);
        expect(errors.mock.calls.map(([, message]) => message).join()).toContain('start it with "/"');
        expect(await feed()).toBe('<feed>3</feed>');
        await writeFile(join(project.srcDir, 'build.ts'), BUILD.replace('<feed>', '<feed>new '));
        await until(feed, '<feed>new 3</feed>');
        await writeFile(
          join(project.srcDir, 'content/articles.ts'),
          ARTICLES.replace("'content/**/*.md'", "'content/guide/s*.md'"),
        );
        await until(feed, '<feed>new 1</feed>');
      } finally {
        errors.mockRestore();
        printed.mockRestore();
        await bundler.dispose();
      }
    });
  }, 60_000);

  test('follows a build file that is added while it runs', async () => {
    const { 'src/build.ts': added, ...without } = APP;
    await withProject(without, async (project, read) => {
      const plugin = PostBuildPlugin({
        ...createTestBuildConfig(project, { serve: true, port: 0 }),
        buildContext: await createBuildContext(project.root),
      });
      const bundler = createBundler({ entryPoints: [project.entryPath], outdir: project.outDir, plugins: [plugin] });
      try {
        await bundler.watch({ root: project.root, ignored: [project.outDir] });
        expect(existsSync(join(project.outDir, 'feed.xml'))).toBe(false);
        await writeFile(join(project.srcDir, 'build.ts'), added!);
        await until(() => read('feed.xml'), '<feed>2</feed>');
      } finally {
        await bundler.dispose();
      }
      // The pages were still being written: that starts no server again
      const started = spyOn(DevServer.prototype, 'start');
      await Bun.sleep(500);
      expect(started).not.toHaveBeenCalled();
      started.mockRestore();
    });
  }, 60_000);
});
