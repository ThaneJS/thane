/**
 * The text of an article in a template, `${data.body}`: what the type check calls an `ArticleBody` is mounted, once where
 * a plain value has it, and tracked where a prop or a signal gives it. What the page shows is in
 * e2e/tests/content.spec.ts.
 */
import { describe, expect, test } from 'bun:test';
import { UNTYPED } from '../../utils/callee-kinds.js';
import { transformDefineComponentSource } from './index.js';

const compile = (template: string): string => {
  const source = `import { defineComponent, html, repeat, signal, when } from 'thane';
export const App = defineComponent<{ article: Article }>(({ props }) => {
  const data = { title: 'a', body: text, article: { body: text } };
  const shown = signal(data);
  return html\`${template}\`;
});
`;
  const isBody = (_file: string, start: number, end: number): boolean => source.slice(start, end).endsWith('.body');
  const types = { ...UNTYPED, isTemplate: isBody, isArticleBody: isBody };
  const out = transformDefineComponentSource(source, '/virtual/article-bodies.ts', undefined, { types });
  if (out === null) throw new Error('not compiled');
  return out;
};

describe('the text of an article in a template', () => {
  test('of a plain value is mounted once', () => {
    expect(compile('<h1>${data.title}</h1>${data.body}')).toMatch(/__mf\(\w+, data\.body\)/);
    expect(compile('<div>${data.article.body}</div>')).toMatch(/__mf\(\w+, data\.article\.body\)/);
  });

  test('of a prop or a signal makes way for the next one', () => {
    expect(compile('<div>${props.article.body}</div>')).toMatch(/__mt\(\w+, \(\) => props\.article\.body\)/);
    expect(compile('<div>${shown().body}</div>')).toMatch(/__mt\(\w+, \(\) => shown\(\)\.body\)/);
  });

  test('stands in a branch, and not in what a branch or a row is given', () => {
    expect(compile('${when(shown().title, html`<div>${data.body}</div>`)}')).toMatch(/__mf\(\w+, data\.body\)/);
    expect(() => compile('${when(shown(), (one) => html`<div>${one.body}</div>`)}')).toThrow('THANE403');
    expect(() => compile('<ul>${repeat([data], (one) => html`<li>${one.body}</li>`)}</ul>')).toThrow('THANE403');
  });
});
