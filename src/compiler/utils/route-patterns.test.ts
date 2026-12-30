/** What the build knows of a route's pattern: the same as the router, whose tests are in src/runtime/router.test.ts */
import { describe, expect, test } from 'bun:test';
import { matchRoute, type RoutesMap } from '../../runtime/router.js';
import { hasParameters, paramsAt, patternOf } from './route-patterns.js';

const PATTERNS = ['/', '/docs/*', '/docs/api/*', '/docs/:page', '/docs/search', '/users/:id/posts', '/:lang/news/*'];
const ROUTES = Object.fromEntries(
  PATTERNS.map((pattern) => [pattern, { component: () => null }]),
) as unknown as RoutesMap;

describe('the pattern of an address', () => {
  test.each([
    ['/', '/'],
    ['/docs', '/docs/*'],
    ['/docs/search', '/docs/search'],
    ['/docs/start', '/docs/:page'],
    ['/docs/guide/signals', '/docs/*'],
    ['/docs/api', '/docs/:page'],
    ['/docs/api/signal', '/docs/api/*'],
    ['/docs/api/signal/more', '/docs/api/*'],
    ['/users/7/posts', '/users/:id/posts'],
    ['/en/news', '/:lang/news/*'],
    ['/users/7', undefined],
  ] as [string, string | undefined][])('%s is that of %s, as the router has it', (address, pattern) => {
    expect(patternOf(address, PATTERNS)).toBe(pattern as string);
    const match = matchRoute(address, ROUTES);
    expect(match?.pattern).toBe(pattern as string);
    if (pattern) expect(paramsAt(pattern, address)).toEqual(match!.params);
  });

  test('has parameters when it stands for more than one address', () => {
    expect(PATTERNS.filter((pattern) => !hasParameters(pattern))).toEqual(['/', '/docs/search']);
  });
});
