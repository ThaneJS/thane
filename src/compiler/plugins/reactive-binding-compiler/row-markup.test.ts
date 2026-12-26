/**
 * A list row whose markup the browser rebuilds is a build error (THANE009), as the same markup is anywhere else.
 * A row reaches its elements by their places in the row as it is written, and the check for this ran only where the
 * compiler looked for a marked node, which a row does for text beside other nodes, for a child and for a nested
 * list. A row that binds whole elements alone built, and the page threw on its first row.
 */
import { describe, expect, test } from 'bun:test';
import { transformDefineComponentSource } from './index.js';
import { ErrorCode, TemplateError } from '../../errors.js';

let fileId = 0;
const compileRow = (row: string): string => {
  const source = `import { defineComponent, signal, html, repeat } from 'thane';
export const App = defineComponent(() => {
  const label = signal('a');
  const items = signal([{ id: 1, name: 'a' }]);
  const open = () => {};
  return html\`<ul>\${repeat(items(), (item) => html\`${row}\`, { key: 'id' })}</ul>\`;
});
`;
  return transformDefineComponentSource(source, `/virtual/row-markup-${fileId++}.ts`, {
    components: new Map(),
    fragments: new Map(),
  })!;
};

describe('a row whose markup the browser rebuilds is a build error', () => {
  const rows: [name: string, row: string][] = [
    ['text of a <div> in a <p>', '<li><p>a<div>${item.name}</div></p></li>'],
    ['an attribute of a <div> in a <p>', '<li><p>a<div class=${item.name}>b</div></p></li>'],
    ['a style of a <div> in a <p>', '<li><p>a<div style="color: ${item.name}">b</div></p></li>'],
    ['an event of a <div> in a <p>', '<li><p>a<div @click=${open}>b</div></p></li>'],
    ['a signal in a <div> in a <p>', '<li><p>a<div title=${label()}>b</div></p></li>'],
    ['a list in a <p>', '<li><p>a<ul><li>${item.name}</li></ul></p></li>'],
    ['a <div> in a table', '<li><table><div>${item.name}</div></table></li>'],
    ['a link in a link', '<li><a href="/one">a<a href="/two">${item.name}</a></a></li>'],
  ];
  for (const [name, row] of rows) {
    test(name, () => {
      let error: unknown;
      try {
        compileRow(row);
      } catch (thrown) {
        error = thrown;
      }
      expect(error).toBeInstanceOf(TemplateError);
      expect((error as TemplateError).code).toBe(ErrorCode.TEMPLATE_STRUCTURE);
    });
  }

  test('a row with nothing bound in it compiles, as such a template does elsewhere', () => {
    expect(compileRow('<li><p>a<div>b</div></p></li>')).toContain('<li><p>a<div>b</div></p></li>');
  });

  test('and so does a row whose markup stays as it is written', () => {
    expect(compileRow('<li><div>a<p>${item.name}</p></div></li>')).toContain('textContent');
  });
});
