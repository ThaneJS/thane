/**
 * `href(pattern, params)` and `navigate(pattern, params)` are typed from the app's routes: a pattern
 * with parameters, and a value for each of its parameters.
 *
 * One program holds the runtime, the route types a build generates for four routes, and a usage file
 * with one case per function; a case's diagnostics are the ones on its lines.
 */
import { describe, expect, test } from 'bun:test';
import { typeCases } from '../compiler/testing/type-cases.js';

const VALID: Record<string, string> = {
  'a pattern and its parameter': "navigate('/users/:id', { id: 7 });",
  'two parameters, a string and a number': "navigate('/users/:id/posts/:post', { id: 'a', post: 2 });",
  'a static path, as before': "navigate('/about');",
  'a folder, what is in it, and its parameter':
    "navigate('/docs'); navigate('/docs/a/b?c#d'); navigate('/docs/*', { '*': 'a/b' }); const p: RoutePaths = href('/docs/*', { '*': 'a' });",
  'a folder in a folder, for a link that shows where the visitor is':
    "isActive('/docs/*'); isActive('/docs/guide/*'); isActive('/about/*'); isActive('/*');",
  'a page of a folder':
    "definePage('/docs/*', ({ route }) => html`${route.params['*'].length}`); defineRoutes({ '/docs/*': { component: page }, notFound: { component: page } });",
  "href's result is a path": "const path: RoutePaths = href('/users/:id', { id: 1 });\n  navigate(path);",
  'a redirect and a guard to routes':
    "defineRoutes({ '/old': { redirectTo: '/about' }, '/me': { component: page, canEnter: () => '/about' }, notFound: { component: page } });",
  'a redirect function and an async guard':
    "defineRoutes({ '/u/:id': { redirectTo: (r) => `/users/${r.params.id}` }, '/x': { component: page, canEnter: async () => true }, notFound: { component: page } });",
};
const INVALID: Record<string, [string, RegExp]> = {
  'a folder without its parameter': ["navigate('/docs/*', {});", /Property '"\*"' is missing/],
  'a path beside a folder': ["navigate('/docsearch');", /not assignable/],
  'a folder that no route has': ["isActive('/docsearch/*');", /not assignable to parameter of type/],
  'a star in the middle': [
    "defineRoutes({ '/a/*/b': { component: page }, notFound: { component: page } });",
    /A '\*' ends a route's path, after a slash/,
  ],
  'a star that is part of a name': [
    "defineRoutes({ '/a/b*': { component: page }, notFound: { component: page } });",
    /A '\*' ends a route's path, after a slash/,
  ],
  'a missing parameter': ["navigate('/users/:id', {});", /Property 'id' is missing/],
  'a parameter the pattern does not have': ["navigate('/users/:id', { id: 1, uid: 1 });", /'uid' does not exist/],
  'a parameter of the wrong type': ["href('/users/:id', { id: true });", /not assignable to type 'string \| number'/],
  'a pattern without parameters': ["href('/about', {});", /not assignable to parameter of type/],
  'a pattern that is not a route': ["href('/missing/:x', { x: 1 });", /not assignable to parameter of type/],
  'a missing second parameter': ["navigate('/users/:id/posts/:post', { id: 1 });", /'post' is missing/],
  'a redirect to a path that is not a route': [
    "defineRoutes({ '/old': { redirectTo: '/missing' }, notFound: { component: page } });",
    /'"\/missing"' is not assignable/,
  ],
  'a guard that returns a path that is not a route': [
    "defineRoutes({ '/me': { component: page, canEnter: () => '/missing' }, notFound: { component: page } });",
    /not assignable/,
  ],
  'a redirect route with a page too': [
    "defineRoutes({ '/old': { redirectTo: '/about', component: page }, notFound: { component: page } });",
    /not assignable/,
  ],
};

const dir = import.meta.dir.replaceAll('\\', '/');
const register = [
  'declare global {',
  '  namespace ThaneTypeRegistry {',
  '    interface RouteTables {',
  "      'src/routes.ts': { routePaths: '/' | '/about' | '/users/:id' | '/users/:id/posts/:post' | '/docs/*'; };",
  '    }',
  '  }',
  '}',
  'export {};',
].join('\n');
const cases = Object.entries({ ...VALID, ...Object.fromEntries(Object.entries(INVALID).map(([k, [c]]) => [k, c])) });
const setup = [
  `import { definePage, html, type RoutePaths } from '${dir}/index.js';`,
  `import { defineRoutes, href, isActive, navigate } from '${dir}/router-exports.js';`,
  `declare const page: import('${dir}/index.js').Component<{}>;`,
];

const errorsOf = typeCases(setup, cases, register);

/** In an app with `/*`, the route of every address that no other one has */
const EVERY: Record<string, [string, RegExp | null]> = {
  'a page of every address, which loads what is there': [
    "const every = definePage('/*', ({ path }) => fetch(path), ({ data }) => html`${data.status}`); defineRoutes({ '/*': { component: every }, '/about': { component: page }, notFound: { component: page } }); defineRoutes({ '/*': { component: () => Promise.resolve(every) }, notFound: { component: page } });",
    null,
  ],
  'every path, a folder of any, and the parameter': [
    "navigate('/'); navigate('/docs/a?b#c'); navigate('/*', { '*': 'a/b' }); isActive('/docs/*'); isActive('/docs/a');",
    null,
  ],
  'a path that starts at no slash': ["navigate('');", /not assignable/],
  'a component, which loads nothing': [
    "defineRoutes({ '/*': { component: page }, notFound: { component: page } });",
    /'\/\*' is every address, so its page has a load/,
  ],
  'a page that loads nothing': [
    "const every = definePage('/*', () => html`Lost`); defineRoutes({ '/*': { component: () => Promise.resolve(every) }, notFound: { component: page } });",
    /'\/\*' is every address, so its page has a load/,
  ],
};
const errorsOfEvery = typeCases(
  setup,
  Object.entries(EVERY).map(([name, [code]]) => [name, code]),
  register.replace("| '/docs/*'", "| '/*'"),
);

describe('typed route parameters', () => {
  test('a pattern with a value for each parameter type-checks, with either navigate', () => {
    expect(errorsOf('setup')).toEqual([]);
    for (const name of Object.keys(VALID)) expect({ [name]: errorsOf(name) }).toEqual({ [name]: [] });
  }, 60_000);

  for (const [name, [, message]] of Object.entries(EVERY)) {
    test(`a route of every address: ${name}${message ? ' is a type error' : ''}`, () => {
      const said = errorsOfEvery(name).map(({ says }) => says);
      if (message) expect(said.join('\n')).toMatch(message);
      else expect(said).toEqual([]);
    }, 60_000);
  }

  for (const [name, [, message]] of Object.entries(INVALID)) {
    test(`${name} is a type error`, () => {
      expect(
        errorsOf(name)
          .map(({ says }) => says)
          .join('\n'),
      ).toMatch(message);
    });
  }
});
