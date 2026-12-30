/** Where a build file's pages and files go in the output, and what is refused because it could go nowhere */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { namedFiles, pageAddress } from './outputs.js';

describe('the page of a route with parameters', () => {
  test('its address is encoded as href() does it, and its folder is named as a host decodes that', () => {
    expect(pageAddress('/docs/:section/:slug', { section: 'guide', slug: 'first-steps' })).toEqual({
      address: '/docs/guide/first-steps',
      folder: 'docs/guide/first-steps',
    });
    expect(pageAddress('/tags/:tag/posts', { tag: 'c# & über 50%' })).toEqual({
      address: '/tags/c%23%20%26%20%C3%BCber%2050%25/posts',
      folder: 'tags/c# & über 50%/posts',
    });
  });

  test('one of a folder has the path below it, and none for the folder itself', () => {
    expect(pageAddress('/docs/*', { '*': 'guide/a b' })).toEqual({
      address: '/docs/guide/a%20b',
      folder: 'docs/guide/a b',
    });
    expect(pageAddress('/docs/*', { '*': '' })).toEqual({ address: '/docs', folder: 'docs' });
    expect(pageAddress('/*', { '*': 'docs/a' })).toEqual({ address: '/docs/a', folder: 'docs/a' });
    expect(pageAddress('/*', { '*': '' })).toEqual({ address: '/', folder: '' });
    expect(() => pageAddress('/docs/*', { '*': 'a/../b' })).toThrow('whose "*" is a step in a path');
    expect(() => pageAddress('/docs/*', {})).toThrow('and no value for "*"');
  });

  test.each([
    [{}, 'and no value for "slug"'],
    [{ slug: 'a', page: '2' }, 'and the route has no parameter "page"'],
    [{ slug: '' }, 'whose "slug" is empty'],
    [{ slug: '..' }, 'whose "slug" is a step in a path'],
    [{ slug: 'a/b' }, 'whose "slug" holds a "/"'],
    [{ slug: 'what?' }, 'whose "slug" holds "?", which a file name cannot'],
    [{ slug: 'a:b' }, 'whose "slug" holds ":", which a file name cannot'],
    [{ slug: 'etc.' }, 'whose "slug" ends in a dot or a space'],
  ] as [Record<string, string>, string][])('%j is refused', (params, message) => {
    expect(() => pageAddress('/docs/:slug', params)).toThrow(
      `pages['/docs/:slug'] has the page ${JSON.stringify(params)}, ${message}`,
    );
  });
});

describe('the files of a build file', () => {
  const out = join(tmpdir(), 'thane-no-such-output');
  let folder = '';
  // Made when the tests run, and not when they are collected
  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'thane-outputs-test-'));
    mkdirSync(join(folder, 'icons'));
    writeFileSync(join(folder, 'robots.txt'), '');
    writeFileSync(join(folder, 'icons', 'a.svg'), '');
  });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  const names = (address: string, taken: [string, string][] = []): string[] => [
    ...namedFiles({ [address]: 'text' }, taken, out, [
      [folder, out],
      [folder, join(out, 'assets')],
      [undefined, undefined],
    ]).keys(),
  ];

  test('are named by their address', () => {
    expect(names('/feed.xml')).toEqual(['feed.xml']);
    expect(names('/content/docs/a b.json')).toEqual(['content/docs/a b.json']);
  });

  test.each([
    ['feed.xml', 'start it with "/"'],
    ['/', 'has a part that is empty'],
    ['/docs/', 'has a part that is empty'],
    ['/../feed.xml', 'has a part that is a step in a path'],
    ['/a\\b', 'which a file name cannot'],
    ['/feed.xml?x', 'which a file name cannot'],
  ])('%s is refused', (address, message) => {
    expect(() => names(address)).toThrow(message);
  });

  test('one that the build writes or copies itself is refused, in any case of its letters', () => {
    const page: [string, string] = ['docs/a/index.html', 'the page /docs/a'];
    expect(() => names('/docs/A/index.html', [page])).toThrow(
      `docs/A/index.html is written twice: the page /docs/a, and files['/docs/A/index.html'].`,
    );
    expect(() => names('/docs/a', [page])).toThrow('docs/a is a file, files[');
    expect(() => names('/docs/a/index.html/x', [page])).toThrow('docs/a/index.html is a file, the page /docs/a, and');
    expect(() => names('/robots.txt')).toThrow(`files['/robots.txt'] is there already: the build copies`);
    expect(() => names('/assets/icons/a.svg')).toThrow('is there already');
    expect(names('/icons/b.svg', [page])).toEqual(['icons/b.svg']);
  });

  test('two pages in one folder are refused', () => {
    expect(() =>
      names('/feed.xml', [
        ['docs/a/index.html', 'the page /docs/a'],
        ['docs/A/index.html', 'the page /docs/A'],
      ]),
    ).toThrow('docs/A/index.html is written twice: the page /docs/a, and the page /docs/A.');
  });
});
