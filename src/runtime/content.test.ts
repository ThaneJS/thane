/**
 * `thane/content` in the app: how the files of the texts are asked for. What a page shows of them is in
 * e2e/tests/content.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { listArticles, loadArticle } from './content.js';
import { articleHead } from './article-head.js';

const original = globalThis.fetch;
let asked: string[] = [];
let answer: (address: string) => Response;

beforeEach(() => {
  asked = [];
  globalThis.fetch = (async (address: string) => {
    asked.push(address);
    return answer(address);
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = original;
});

const route = (path: string) => ({ pattern: '/docs/:slug', path }) as const;

describe('the files of the texts', () => {
  test('a list is asked for once, and an empty folder is an empty list', async () => {
    answer = () => Response.json([{ path: '/blog/a', title: 'A' }]);
    expect(await listArticles('/blog')).toEqual([{ path: '/blog/a', title: 'A' }] as never);
    await listArticles('/blog');
    expect(asked).toEqual(['/content/lists/blog.json']);
    await listArticles('/');
    expect(asked[1]).toBe('/content/lists/index.json');
    answer = () => new Response('', { status: 404 });
    expect(await listArticles('/none')).toEqual([]);
  });

  test('an address that no text has gives null, also from a host that answers with the app’s page', async () => {
    answer = () => new Response('', { status: 404 });
    expect(await loadArticle(route('/docs/a'))).toBeNull();
    answer = () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    expect(await loadArticle(route('/docs/b/'))).toBeNull();
    expect(asked).toEqual(['/content/pages/docs/a.json', '/content/pages/docs/b.json']);
  });

  test('a host that fails is an error, and the next time it is asked again', async () => {
    answer = () => new Response('', { status: 503 });
    expect(loadArticle(route('/docs/c'))).rejects.toThrow('/content/pages/docs/c.json was answered with 503.');
    await Promise.resolve();
    await Bun.sleep(0);
    answer = () => new Response('', { status: 404 });
    expect(await loadArticle(route('/docs/c'))).toBeNull();
    expect(asked).toHaveLength(2);
  });
});

describe('the head of an article', () => {
  test('is its front matter, and one with a date is an article for a search engine', () => {
    // With the fields of the app's own, for those of its `customMeta`, and without what a text may mean something else by
    expect(
      articleHead({ path: '/about', title: 'About', markdown: '/about.md', category: 'x', type: 'guide' }),
    ).toEqual({
      path: '/about',
      title: 'About',
      markdown: '/about.md',
      category: 'x',
    });
    const head = articleHead({
      path: '/blog/a',
      title: 'A',
      description: 'D',
      date: '2026-12-01',
      updated: '2026-12-02',
      author: 'Ann',
      image: '/a.png',
      robots: 'noindex',
      canonical: 'https://other.example/a',
    });
    expect(head).toMatchObject({
      title: 'A',
      description: 'D',
      type: 'article',
      image: '/a.png',
      robots: 'noindex',
      canonical: 'https://other.example/a',
      jsonLd: { '@type': 'Article', 'headline': 'A', 'datePublished': '2026-12-01', 'dateModified': '2026-12-02' },
    });
  });
});
