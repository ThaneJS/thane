/** The fields between the two lines `---` at the start of a text (front-matter.ts) */
import { describe, expect, test } from 'bun:test';
import { readFrontMatter } from './front-matter.js';

const read = (yaml: string) => readFrontMatter(`---\n${yaml}\n---\nText.\n`);
const messages = (yaml: string): string[] => read(yaml).problems.map(({ message }) => message);

describe('the front matter of a text', () => {
  test('its fields, and where the text below it starts', () => {
    const { fields, end, problems } = read('title: First steps\ndate: 2026-12-30\norder: 2\ntags: [a, b]\nmy-own: 1');
    expect(fields).toEqual({
      'title': 'First steps',
      'date': '2026-12-30',
      'order': 2,
      'tags': ['a', 'b'],
      'my-own': 1,
    });
    expect(
      `---\ntitle: First steps\ndate: 2026-12-30\norder: 2\ntags: [a, b]\nmy-own: 1\n---\nText.\n`.slice(end),
    ).toBe('Text.\n');
    expect(problems).toEqual([]);
  });

  test('a text without one, and one that starts with a line', () => {
    expect(readFrontMatter('# Title\n')).toMatchObject({ fields: {}, end: 0, problems: [] });
    expect(readFrontMatter('\n---\ntitle: x\n---\n')).toMatchObject({ fields: {}, end: 0 });
    expect(read('')).toMatchObject({ fields: {}, problems: [] });
  });

  test('a field without a value is not there', () => {
    expect(read('title: T\ndescription:').fields).toEqual({ title: 'T' });
  });

  test('a day, with a time or without; no other date', () => {
    expect(messages('date: 2026-12-30')).toEqual([]);
    expect(messages('updated: 2026-12-30T10:00:00Z')).toEqual([]);
    for (const day of ['30.12.2026', '2026-13-01', 'December 30', '2026']) {
      expect(messages(`date: ${day}`)).toHaveLength(1);
    }
  });

  test('a value of another kind says how to write it, at its line', () => {
    const { problems, fields } = read('title: T\norder: first');
    expect(problems).toEqual([
      {
        message: 'The field `order` is `"first"`, and it has to be a number.',
        fix: 'Write it like this: `order: 3`.',
        at: 13,
      },
    ]);
    expect(fields).toEqual({ title: 'T' });
    expect(messages('title: 2026')).toEqual(['The field `title` is `2026`, and it has to be a text.']);
    expect(messages('draft: yes')).toEqual(['The field `draft` is `"yes"`, and it has to be true or false.']);
  });

  test('a misspelled field of Thane’s; a field of the app’s that is only like one', () => {
    expect(read('descripton: x').problems[0]!.fix).toContain('Write `description`');
    expect(read('Title: x').problems[0]!.fix).toContain('Write `title`');
    expect(messages('authors: [a]\nborder: 1\nimages: []\ndates: 2\ntags: []\ncategory: x')).toEqual([]);
  });

  test('a name that every article has', () => {
    expect(messages('body: x\nheadings: 1')).toHaveLength(2);
  });

  test('what is no YAML is said at its field', () => {
    const { problems } = read('title: T\nnote: a: b\norder: 1');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ message: 'The front matter cannot be read as YAML at `note: a: b`.', at: 13 });
    expect(messages('just words')).toHaveLength(1);
    expect(readFrontMatter('---\ntitle: T\n').problems[0]!.message).toContain('has no end');
  });
});
