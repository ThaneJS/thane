/** `sitemap.xml`: the pages that a production build of an app with a `siteUrl` lists for search engines */
import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runBuild } from '../../cli/build.js';
import { findBrowser } from '../../cli/prerender/browser.js';
import type { BuildConfig } from '../../cli/types.js';
import {
  PROD_BUILD,
  createTempProject,
  createTestBuildConfig,
  removeTempProject,
} from '../../testing/build-project.js';
import { listedAddress, ownAddress, sitemapOf } from './sitemap.js';

const canonical = (href: string) => ({ link: { rel: 'canonical', href } });
const robots = (content: string) => ({ meta: { name: 'robots', content } });

describe('whether a page is listed', () => {
  const own = 'https://example.com/a';

  test('under its canonical address, when that is its own, in any spelling', () => {
    expect(listedAddress([canonical(own)], own)).toBe(own);
    expect(listedAddress([canonical('https://example.com/%C3%BCber')], 'https://example.com/über')).toBe(
      'https://example.com/%C3%BCber',
    );
  });

  test('not with another page’s address, with none, or when it says noindex', () => {
    expect(listedAddress([canonical('https://example.com/b')], own)).toBeNull();
    expect(listedAddress([], own)).toBeNull();
    expect(listedAddress([robots('noindex, follow'), canonical(own)], own)).toBeNull();
    expect(listedAddress([robots('NONE'), canonical(own)], own)).toBeNull();
    expect(listedAddress([robots('index, max-image-preview:large'), canonical(own)], own)).toBe(own);
  });

  test('its own address follows the site’s: a siteUrl with a path, and a slash at the end', () => {
    expect(ownAddress({ siteUrl: 'https://ada.example/site/' }, '/a')).toBe('https://ada.example/site/a');
    expect(ownAddress({ siteUrl: 'https://example.com', trailingSlash: true }, '/a')).toBe('https://example.com/a/');
    expect(ownAddress({}, '/a')).toBeUndefined();
  });

  test('an address is written as the text of an element, with the day of its last change where that is known', () => {
    const sitemap = sitemapOf(
      new Map([
        ["https://example.com/a&b'c", undefined],
        ['https://example.com/d', '2026-12-30'],
      ]),
    );
    expect(sitemap).toContain('<url><loc>https://example.com/a&amp;b&apos;c</loc></url>');
    expect(sitemap).toContain('<url><loc>https://example.com/d</loc><lastmod>2026-12-30</lastmod></url>');
  });
});

describe('the sitemap of a build', () => {
  const FILES: Record<string, string> = {
    'src/pages.ts': `import { definePage, html } from 'thane';
import { navigate, setMeta } from 'thane/router';
export const Home = definePage('/', () => html\`<h1>home</h1>\`);
export const Plain = definePage('/plain', () => html\`<h1>plain</h1>\`);
export const Draft = definePage('/draft', () => {
  setMeta({ robots: 'noindex' });
  return { template: html\`<h1>draft</h1>\` };
});
export const Away = definePage('/away', () => {
  navigate('/');
  return { template: html\`<h1>away</h1>\` };
});
export const Gone = definePage('/gone', async () => null as string | null, ({ data }) => html\`<h1>\${data}</h1>\`);
export const Doc = definePage('/docs/:slug', ({ route }) => html\`<h1>\${route.params.slug}</h1>\`);
export const User = definePage('/users/:id', ({ route }) => html\`<h1>\${route.params.id}</h1>\`);
export const Missing = definePage('notFound', () => html\`<h1>missing</h1>\`);
`,
    'src/routes.ts': `import { defineRoutes } from 'thane/router';
import { Away, Doc, Draft, Gone, Home, Missing, Plain, User } from './pages.js';
export default defineRoutes(
  {
    '/': { component: Home },
    '/plain': { component: Plain, meta: { title: 'Plain' } },
    '/hidden': { component: Plain, meta: { robots: 'noindex' } },
    '/copy': { component: Plain, meta: { canonical: '/plain' } },
    '/draft': { component: Draft },
    '/away': { component: Away },
    '/gone': { component: Gone },
    '/old': { redirectTo: '/plain' },
    '/members': { component: Plain, canEnter: () => true },
    '/docs/:slug': { component: Doc },
    '/users/:id': { component: User },
    'notFound': { component: Missing },
  },
  { meta: { siteUrl: 'https://example.com' } },
);
`,
    'src/build.ts': `import { defineBuild } from 'thane/build';
export default defineBuild({ pages: { '/docs/:slug': [{ slug: 'first steps' }] } });
`,
  };

  /** The paths a build lists, or null for one without a sitemap; `text` is another file that has its place */
  const listed = async (
    files: Record<string, string>,
    config: Partial<BuildConfig> = {},
  ): Promise<string[] | string | null> => {
    const project = await createTempProject(
      "import { mount } from 'thane';\nimport Routes from './routes.js';\nmount(Routes);\n",
      files,
    );
    try {
      const publicInputDir = join(project.root, 'public');
      await runBuild(createTestBuildConfig(project, { ...PROD_BUILD, publicInputDir, ...config }));
      const file = join(project.outDir, 'sitemap.xml');
      if (!existsSync(file)) return null;
      const text = await readFile(file, 'utf8');
      const paths = [...text.matchAll(/<loc>https:\/\/example\.com([^<]*)<\/loc>/g)].map(([, path]) => path!);
      return paths.length > 0 ? paths : text;
    } finally {
      await removeTempProject(project);
    }
  };

  test('has the pages that anyone may find, and those of the build file', async () => {
    expect(await listed(FILES)).toEqual(['/', '/plain', '/draft', '/away', '/gone', '/docs/first%20steps']);
  }, 30_000);

  test.skipIf(!findBrowser())(
    'with --prerender: as the pages say it themselves, and none that leads elsewhere',
    async () => {
      expect(await listed(FILES, { prerender: true })).toEqual(['/', '/plain', '/docs/first%20steps']);
    },
    60_000,
  );

  test('is the app’s own where it has one, and there is none without a siteUrl, or for development', async () => {
    expect(await listed({ ...FILES, 'public/sitemap.xml': 'own' })).toBe('own');
    expect(
      await listed({
        ...FILES,
        'src/build.ts': FILES['src/build.ts']!.replace('({', "({ files: { '/sitemap.xml': 'built' },"),
      }),
    ).toBe('built');
    const noSite = FILES['src/routes.ts']!.replace("siteUrl: 'https://example.com'", "title: 'Site'");
    expect(await listed({ ...FILES, 'src/routes.ts': noSite })).toBeNull();
    expect(await listed(FILES, { isProd: false })).toBeNull();
  }, 60_000);
});
