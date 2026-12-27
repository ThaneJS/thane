import { describe, expect, test } from 'bun:test';
import { hostTag } from './child-hosts.js';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;
const compile = (children: string, template: string): string => {
  const source = `import { defineComponent, html, mount } from 'thane';
${children}
export const App = defineComponent(() => html\`${template}\`);
`;
  const out = transformDefineComponentSource(source, `/virtual/host-tag-${fileId++}.ts`);
  if (out === null) throw new Error('not compiled');
  return out;
};
const child = (name: string): string => `const ${name} = defineComponent(() => html\`<span>in</span>\`);`;

describe('The element a child component is mounted in', () => {
  test('is named by the selector, and by the selector with a hyphen when that is an element of HTML', () => {
    expect(hostTag('todo-item')).toBe('todo-item');
    expect(hostTag('card')).toBe('card');
    for (const name of ['dialog', 'link', 'input', 'select', 'button', 'header', 'image', 'template', 'title', 'a']) {
      expect(hostTag(name)).toBe(`${name}-`);
    }
  });

  test('a component declared under the name of an element of HTML is not mounted in that element', () => {
    const out = compile(
      child('Dialog') + child('Link') + child('Card'),
      '<div>${Dialog({})}${Link({})}${Card({})}</div>',
    );
    expect(out).toContain('<dialog-></dialog->');
    expect(out).toContain('</dialog->');
    expect(out).toContain('<link-></link->');
    expect(out).toContain('<card></card>');
    expect(out).not.toMatch(/<dialog[ >]|<link[ >]/);
    // Its class, which scopes its styles, is a name of Thane's own
    expect(out).toMatch(/__registerComponent(?:Lean)?\('_dialog'/);
  });

  test('a host that compiled code creates, where the parser keeps none in the template, has the same name', () => {
    const out = compile(child('Option'), '<select>${Option({})}</select>');
    expect(out).toContain("document.createElement('option-')");
  });

  test('a component that is a whole row of a list is mounted in its own element, as anywhere else', () => {
    const row = (name: string) =>
      compile(child('Card') + child('Dialog'), `<ul>\${repeat([1, 2], (n) => ${name}({}))}</ul>`);
    expect(row('Card')).toMatch(/const (__tpl_\w+) = __re\('card', '_card'\);[\s\S]* = \1\.cloneNode\(\);/);
    expect(row('Dialog')).toContain("__re('dialog-', '_dialog')");
    expect(row('Card')).not.toContain('createElement');
  });

  test('a production build gives a row the short name that it gives the selector', () => {
    const source = `import { defineComponent, html, repeat } from 'thane';
${child('UiCard')}
export const App = defineComponent(() => html\`<ul>\${repeat([1, 2], (n) => UiCard({}))}</ul>\`);
`;
    const out = transformDefineComponentSource(source, `/virtual/host-tag-${fileId++}.ts`, undefined, {
      selectorMap: new Map([['ui-card', 'x-a']]),
    });
    expect(out).toContain("__re('x-a', 'x-a')");
  });

  test('a row that calls a component the compiler does not know by name is mounted in a div', () => {
    const out = compile(child('Card') + 'const Alias = Card;', '<ul>${repeat([1, 2], (n) => Alias({}))}</ul>');
    expect(out).toContain("document.createElement('div')");
  });
});
