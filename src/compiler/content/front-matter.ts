/**
 * The front matter of a text: the fields between the two lines `---` at its start, written as YAML.
 *
 *   ---
 *   title: First steps
 *   date: 2026-12-30
 *   ---
 */
import { snippet } from '../errors.js';
import { closestName } from '../utils/closest-name.js';

/** What is wrong with a text, and where in it */
export interface TextProblem {
  message: string;
  fix: string;
  /** The offset in the text as written */
  at: number;
}

export interface FrontMatter {
  fields: Record<string, unknown>;
  /** Where the text below it starts */
  end: number;
  problems: TextProblem[];
  /** Where a field is written */
  placeOf: (field: string) => number;
}

/** What each field of Thane's own has to be. Any other field is the app's, and may be anything */
const OWN_FIELDS: Readonly<Record<string, 'text' | 'day' | 'number' | 'true or false'>> = {
  title: 'text',
  description: 'text',
  date: 'day',
  updated: 'day',
  author: 'text',
  image: 'text',
  order: 'number',
  draft: 'true or false',
  robots: 'text',
  canonical: 'text',
};

/** Those of them that no other field is likely to be named like: `descripton` is a mistake, and `border` is not one */
const LONG_FIELDS = ['title', 'description', 'updated', 'author', 'robots', 'canonical'];

/** The field of Thane's own that a name is a misspelling of. `authors` is a field of the app's */
const misspelled = (name: string): string | undefined => {
  if (Object.hasOwn(OWN_FIELDS, name)) return undefined;
  const near = closestName(name, LONG_FIELDS);
  return near && name.length >= 4 && name !== `${near}s` ? near : undefined;
};

/** What an article has besides its fields */
const TAKEN = new Set(['path', 'body', 'headings', 'markdown']);

const DAY = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;

const EXAMPLES = {
  'text': 'title: "2026"',
  'day': 'date: 2026-12-30',
  'number': 'order: 3',
  'true or false': 'draft: true',
};

const isOf = (value: unknown, kind: 'text' | 'day' | 'number' | 'true or false'): boolean => {
  if (kind === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (kind === 'true or false') return typeof value === 'boolean';
  if (typeof value !== 'string' || value.trim() === '') return false;
  return kind === 'text' || (DAY.test(value) && !Number.isNaN(Date.parse(value)));
};

const parses = (yaml: string): boolean => {
  try {
    Bun.YAML.parse(yaml);
    return true;
  } catch {
    return false;
  }
};

export const readFrontMatter = (text: string): FrontMatter => {
  const none = { fields: {}, end: 0, problems: [], placeOf: () => 0 };
  const opening = /^---[ \t]*\n/.exec(text)?.[0].length;
  if (!opening) return none;
  const closing = /^(?:---|\.\.\.)[ \t]*(?:\n|$)/m.exec(text.slice(opening));
  if (!closing) {
    const problem = {
      message: 'The front matter has no end: the text starts with the line `---`, and no second one follows.',
      fix: 'Write the line `---` below the last field.',
      at: 0,
    };
    return { ...none, end: text.length, problems: [problem] };
  }
  const yaml = text.slice(opening, opening + closing.index);
  const end = opening + closing.index + closing[0].length;
  const problems: TextProblem[] = [];

  /** The fields as they are written, each with its place */
  const entries = [...yaml.matchAll(/^(?:"([^"\n]+)"|'([^'\n]+)'|([^\s#'":-][^:\n]*?))[ \t]*:(?=\s|$)/gm)];
  const places = new Map(entries.map((entry) => [entry[1] ?? entry[2] ?? entry[3]!, opening + entry.index]));
  const placeOf = (field: string): number => places.get(field) ?? 0;

  let value: unknown = null;
  try {
    value = Bun.YAML.parse(yaml);
  } catch {
    // The reader does not say where: it is the first field that does not parse by itself
    const wrong = entries.findIndex((entry, i) => !parses(yaml.slice(entry.index, entries[i + 1]?.index)));
    const at = entries[wrong]?.index ?? 0;
    const line = yaml.slice(at).split('\n', 1)[0]!;
    problems.push({
      message: `The front matter cannot be read as YAML at \`${snippet(line)}\`.`,
      fix: 'Put a value that holds `: ` or `#`, or starts with a sign, in quotes: `title: "Signals: an introduction"`.',
      at: opening + at,
    });
    return { fields: {}, end, problems, placeOf };
  }
  if (value === null || value === undefined) return { fields: {}, end, problems, placeOf };
  if (typeof value !== 'object' || Array.isArray(value)) {
    problems.push({
      message: 'The front matter holds no fields: each line of it is a name, a colon and a value.',
      fix: 'Write it as fields, `title: First steps`, or take the two lines `---` away.',
      at: opening,
    });
    return { fields: {}, end, problems, placeOf };
  }

  const fields: Record<string, unknown> = {};
  for (const [name, given] of Object.entries(value)) {
    // `description:` without a value is a field that is not there
    if (given === null) continue;
    if (TAKEN.has(name)) {
      problems.push({
        message: `The front matter has a field \`${name}\`, which every article has from Thane.`,
        fix: 'Give the field another name.',
        at: placeOf(name),
      });
      continue;
    }
    const near = misspelled(name);
    if (near) {
      problems.push({
        message: `The front matter has a field \`${snippet(name, 30)}\`, which nothing of Thane's reads.`,
        fix: `Write \`${near}\`, or give a field of your own a name that is less like it.`,
        at: placeOf(name),
      });
      continue;
    }
    const kind = Object.hasOwn(OWN_FIELDS, name) ? OWN_FIELDS[name] : undefined;
    if (kind && !isOf(given, kind)) {
      problems.push({
        message: `The field \`${name}\` is \`${snippet(String(JSON.stringify(given)), 40)}\`, and it has to be ${kind === 'text' || kind === 'number' || kind === 'day' ? `a ${kind}` : kind}.`,
        fix: `Write it like this: \`${EXAMPLES[kind].replace(/^\w+/, name)}\`.`,
        at: placeOf(name),
      });
      continue;
    }
    fields[name] = given;
  }
  return { fields, end, problems, placeOf };
};
