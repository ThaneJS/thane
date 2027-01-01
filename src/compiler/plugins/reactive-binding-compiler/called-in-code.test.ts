/**
 * THANE403 for a component, a `when()` or a `repeat()` called in code: each is compiled where a template takes it, and
 * stopped the page with "Card is not a function" anywhere else.
 */
import { describe, expect, test } from 'bun:test';
import { ErrorCode, TemplateError } from '../../errors.js';
import { transformDefineComponentSource } from './index.js';

const NAMES = { components: new Map([['Card', { selector: 'x-card' }]]), fragments: new Map() };

const compile = (template: string, setup = '', imports = "import { Card } from './card.js';"): string | null =>
  transformDefineComponentSource(
    `import { defineComponent, html, signal, when, repeat, computed } from 'thane';
${imports}
export const App = defineComponent(() => {
  const open = signal(false);
  const items = signal([{ id: 1 }]);
  ${setup}
  return { template: html\`${template}\` };
});
`,
    '/virtual/called-in-code.ts',
    NAMES,
  );

/** The code that each error quotes, with the error's own code */
const refused = (template: string, setup?: string): string[] => {
  try {
    compile(template, setup);
  } catch (error) {
    if (error instanceof TemplateError)
      return error.all().map(({ code, problem }) => `${code} ${problem.split('`')[1]}`);
    throw error;
  }
  return [];
};

describe('a component or a directive called in code is THANE403', () => {
  test('held in a const, given by a function, or in a list', () => {
    for (const setup of [
      'const card = Card({ n: 1 });',
      'const make = () => Card({ n: 1 });',
      'const cards = [Card({ n: 1 })];',
      'const card = computed(() => Card({ n: 1 }));',
    ]) {
      expect(refused('<p>a</p>', setup)).toEqual([`${ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES} Card({ n: 1 })`]);
    }
    expect(refused('<p>a</p>', 'const part = when(open(), Card({}));')).toEqual(['THANE403 when(open(), Card({}))']);
  });

  test('in a slot that is another expression than the call: each call, and what to write', () => {
    expect(refused('${Card({ body: open() ? Card({ n: 1 }) : Card({ n: 2 }) })}')).toEqual([
      'THANE403 Card({ n: 1 })',
      'THANE403 Card({ n: 2 })',
    ]);
    expect(refused('${Card({ row: (item) => Card({ item }) })}')).toEqual(['THANE403 Card({ item })']);
    expect(() => compile('${Card({ body: open() && Card({ n: 1 }) })}')).toThrow(
      '`when(open(), A, B)` picks one of two.',
    );
  });

  test('a list as a slot, which a template holds', () => {
    expect(() => compile('${Card({ body: repeat(items(), (item) => Card({ item })) })}')).toThrow(
      'Write it as a whole `${…}` of a template',
    );
  });

  test('in a handler', () => {
    expect(refused('<button @click=${() => Card({ n: 1 })}>a</button>')).toEqual(['THANE403 Card({ n: 1 })']);
  });

  test('not where a template takes it', () => {
    for (const template of [
      '${Card({ n: 1 })}',
      '${(Card({ n: 1 }))}',
      '${when(open(), Card({}), when(items().length, (n) => Card({ n })))}',
      '${repeat(items(), (item) => Card({ item }), { key: "id" })}',
      '${Card({ body: Card({ body: when(open(), Card({})) }) })}',
      '${Card({ body: (Card({}) as Fragment) })}',
      '${when(data, (d) => Card({ d }), { loading: Card({}), failed: Card({}) })}',
    ]) {
      expect(refused(template, 'const data = computed(async () => 1);')).toEqual([]);
    }
  });

  test('nor a function of the app that has the name of a directive', () => {
    expect(
      refused(
        '<p>${total}</p>',
        'const sum = (repeat: (n: number) => number) => repeat(2);\n  const total = sum((n) => n);',
      ),
    ).toEqual([]);
  });
});
