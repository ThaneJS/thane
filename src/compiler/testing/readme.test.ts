/**
 * The README's first example is what a visitor sees of Thane first, so it is run as it is written: in an app with
 * the module it imports and a route for a product, the check prints the two errors shown under it. Their `docs:`
 * lines are left out there. With both corrected, as the errors say, it passes.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkFiles } from './examples.js';

const readme = readFileSync(join(process.cwd(), 'README.md'), 'utf8').replaceAll('\r\n', '\n');
const [, example, output] = /```typescript\n([\s\S]*?)```\n\n```text\n([\s\S]*?)\n```/.exec(readme)!;

const check = async (search: string): Promise<string> => {
  const printed = await checkFiles({
    'src/components/Search.ts': search,
    'src/services/Api.ts': `export interface Product { id: string; name: string }
export const api = {
  search: async (query: string, signal: AbortSignal): Promise<Product[]> =>
    (await fetch('/api/products?q=' + encodeURIComponent(query), { signal })).json() as Promise<Product[]>,
};
`,
    'src/pages/Product.ts': `import { definePage, html } from 'thane';
export const ProductPage = definePage('/products/:id', ({ route }) => html\`<h1>\${route.params.id}</h1>\`);
`,
    'src/main.ts': `import { mount } from 'thane';
import { defineRoutes } from 'thane/router';
mount(defineRoutes({
  '/': { component: () => import('./components/Search.js').then((m) => m.Search) },
  '/products/:id': { component: () => import('./pages/Product.js').then((m) => m.ProductPage) },
  notFound: { component: () => import('./components/Search.js').then((m) => m.Search) },
}));
`,
  });
  return printed.replace(/\n {2}docs: .*/g, '');
};

describe("the README's first example", () => {
  test('the check prints what the README shows', async () => {
    expect(await check(example!)).toBe(output!);
  }, 60_000);

  test('and passes with both mistakes corrected', async () => {
    const corrected = example!
      .replace('/product/${', '/products/${')
      .replace('Searching…</p>`', 'Searching…</p>`, failed: html`<p>${products.error()?.message}</p>`');
    expect(corrected).not.toContain('/product/$');
    expect(await check(corrected)).toBe('');
  }, 60_000);
});
