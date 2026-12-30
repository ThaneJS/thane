/**
 * The texts in a project's `content/` folder, each an article with the address its file gives it:
 * `content/docs/start.md` is `/docs/start`, `content/docs/index.md` is `/docs`, and `content/index.md` is `/`.
 */
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { safeReadFile } from '../utils/index.js';
import { NO_FILE_NAME } from '../build-file/outputs.js';
import { readFrontMatter, type TextProblem } from './front-matter.js';
import { leadingTitle } from './render.js';
import { scan, type Scan } from './scan.js';

/** The folder of a project's texts, beside its `src` */
export const CONTENT_FOLDER = 'content';

/** The entry an app imports to show them */
export const CONTENT_ENTRY = 'thane/content';

export interface Article {
  /** Its file, with the whole path */
  file: string;
  /** The address it is shown at: `/docs/first%20steps` */
  path: string;
  /** The address of the folder its file is in: `/docs` for `docs/start.md`, and for `docs/index.md` */
  folder: string;
  title: string;
  /** Every field of its front matter but the title */
  fields: Record<string, unknown>;
  /** The text as it is written, and where it starts below the front matter */
  text: string;
  from: number;
  scan: Scan;
  /** Where the title is written in the text, which the page shows by itself: none when the front matter gives it alone */
  heading: { start: number; end: number; text: string } | undefined;
  /** What is wrong with its front matter, and what is wrong with its markup */
  problems: { fields: TextProblem[]; markup: TextProblem[] };
}

/** The address of a file, from its name in the content folder: `docs/index.md` is `/docs` */
const addressOf = (name: string): string => {
  const parts = name.replace(/\.md$/, '').split('/');
  if (parts.at(-1) === 'index') parts.pop();
  return '/' + parts.map(encodeURIComponent).join('/');
};

/** What a file says by itself, which stays as long as its text does */
const read = (file: string, name: string, text: string): Article => {
  const { fields, end, problems, placeOf } = readFrontMatter(text);
  const scanned = scan(text, end);
  const heading = leadingTitle(text, scanned, end);
  const { title: written, ...others } = fields;
  const title = (written as string | undefined) ?? heading?.title ?? '';
  if (!title && problems.length === 0) {
    problems.push({
      message: 'This text has no title: nothing names it in the browser, in a search or in a list of articles.',
      fix: 'Start it with a heading, `# First steps`, or give its front matter a `title: First steps`.',
      at: end,
    });
  } else if (written !== undefined && heading && heading.title !== written) {
    problems.push({
      message: 'This text has two titles: the `title` of its front matter, and another one in its first heading.',
      fix: 'Take one of them away: a page shows the title once, as `data.title`.',
      at: placeOf('title'),
    });
  }
  if (NO_FILE_NAME.test(name) || name.split('/').some((part) => /^\.+$/.test(part.replace(/\.md$/, '')))) {
    problems.push({
      message: 'The name of this file cannot be an address on every system.',
      fix: 'Name it with letters, digits and hyphens: `first-steps.md`.',
      at: 0,
    });
  }
  return {
    file,
    path: addressOf(name),
    folder: '/' + name.split('/').slice(0, -1).map(encodeURIComponent).join('/'),
    title,
    fields: others,
    text,
    from: end,
    scan: scanned,
    heading,
    problems: { fields: problems, markup: scanned.problems },
  };
};

const known = new Map<string, { text: string; article: Article }>();

/** The article of a text of the content folder `folder`, whose name in it is `name` */
export const articleOf = (folder: string, name: string, written: string): Article => {
  const file = join(folder, name);
  // An editor may write a mark in front of the text, and Windows ends a line with two signs
  const text = written.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  const before = known.get(file);
  if (before?.text === text) return before.article;
  const article = read(file, name, text);
  known.set(file, { text, article });
  return article;
};

/** The names of the files in a content folder, without those of a tool (`.obsidian/`); none when it is not there */
export const contentFiles = async (folder: string): Promise<string[]> => {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(folder.length + 1)
        .replaceAll('\\', '/'),
    )
    .filter((name) => !name.split('/').some((part) => part.startsWith('.')))
    .sort();
};

/** Every article of a content folder, in the order of the files */
export const readArticles = async (folder: string): Promise<Article[]> => {
  const names = (await contentFiles(folder)).filter((name) => name.endsWith('.md'));
  const texts = await Promise.all(names.map((name) => safeReadFile(join(folder, name))));
  return names.flatMap((name, i) => (texts[i] === null ? [] : [articleOf(folder, name, texts[i]!)]));
};

/** In a list: by `order`, then the newest first, then by address. The page of the folder itself comes first */
export const inOrder = (a: Article, b: Article): number => {
  const order = ({ fields }: Article): number => (fields['order'] as number | undefined) ?? Infinity;
  const date = ({ fields }: Article): string => (fields['date'] as string | undefined) ?? '';
  const [x, y] = [order(a), order(b)];
  if (x !== y) return x < y ? -1 : 1;
  if (date(a) !== date(b)) return date(a) > date(b) ? -1 : 1;
  return a.path.localeCompare(b.path, 'en', { numeric: true });
};

/** The folders an address is in, from the nearest: `/docs/guide/signals` is in `/docs/guide`, `/docs` and `/` */
export const foldersOf = (path: string): string[] => {
  const folders: string[] = [];
  for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1)) folders.push(path.slice(0, at));
  return path === '/' ? [] : [...folders, '/'];
};

/** The pattern of the route that an address opens, as the router matches it: an exact one before one with parameters */
export const patternOf = (path: string, patterns: readonly string[]): string | undefined => {
  if (patterns.includes(path) && !path.includes('/:')) return path;
  const parts = path.split('/');
  return patterns.find((pattern) => {
    const wanted = pattern.split('/');
    return wanted.length === parts.length && wanted.every((part, i) => part.startsWith(':') || part === parts[i]);
  });
};
