/**
 * Runs an app's build file and gives the build what it says: `bun run.js <build file> <output folder>`, started by
 * build-file.ts with the project as its folder. A process of its own, so that each run loads the file and what it
 * imports as they are now, and so that nothing the file does reaches the build.
 */
import { readFileSync } from 'node:fs';
import { dirname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { BuildFile } from './index.js';
import { startRun } from './shared.js';

/** What a run sends the build */
export interface RunResult {
  /** The build file and every module of the project it reaches: `thane dev` runs it again when one changes */
  modules: string[];
  /** The patterns it gave `filesIn()`, each with the files it found */
  patterns: ReadonlyMap<string, readonly string[]>;
  /** What it says. Without one the file has thrown, and the error is printed, or `problem` says what is wrong */
  build?: {
    pages: Record<string, Record<string, string>[]>;
    files: Record<string, string | Uint8Array>;
    texts: Record<string, string>;
  };
  problem?: string;
  /** What it threw, and where in the project's modules */
  thrown?: { message: string; at?: BuildFilePlace };
}

export interface BuildFilePlace {
  file: string;
  line: number;
  column: number;
}

const LOADERS: Record<string, 'ts' | 'tsx' | 'js' | 'jsx'> = { ts: 'ts', tsx: 'tsx', js: 'js', jsx: 'jsx' };

/** The modules a file reaches, without packages: what its imports resolve to, as Bun resolves them */
const modulesOf = (entry: string): string[] => {
  const found = new Set([entry]);
  for (const file of found) {
    const loader = LOADERS[/\.[cm]?([jt]sx?)$/.exec(file)?.[1] ?? ''];
    if (!loader) continue;
    try {
      const source = readFileSync(file, 'utf8');
      for (const { path } of new Bun.Transpiler({ loader }).scanImports(source)) {
        if (/^(thane(\/|$)|node:|bun(:|$))/.test(path)) continue;
        const module = Bun.resolveSync(path, dirname(file));
        if (!/[\\/]node_modules[\\/]/.test(module)) found.add(module);
      }
    } catch {
      /* a mistake in the file, or an import that is not there: loading the file says so */
    }
  }
  return [...found];
};

const kindOf = (value: unknown): string => {
  if (value === null || value === undefined) return String(value);
  if (value instanceof Promise) return 'a promise: await it';
  if (Array.isArray(value)) return 'an array';
  return typeof value === 'object' ? 'an object' : `a ${typeof value}`;
};

/** What the file says, or what is wrong with it: the types say the same, and a build may run without them */
const checked = (build: unknown): Pick<RunResult, 'build' | 'problem'> => {
  if (typeof build !== 'object' || build === null || build instanceof Promise) {
    return { problem: `has no build as its default export: write \`export default defineBuild({ … })\`.` };
  }
  const { pages = {}, files = {}, texts = {} } = build as BuildFile;
  const given: NonNullable<RunResult['build']> = { pages: {}, files: {}, texts: {} };
  for (const [pattern, values] of Object.entries(pages as Record<string, unknown>)) {
    if (!Array.isArray(values)) return { problem: `pages['${pattern}'] is a list of values, not ${kindOf(values)}.` };
    given.pages[pattern] = [];
    for (const value of values as unknown[]) {
      if (typeof value !== 'object' || value === null) {
        return { problem: `pages['${pattern}'] holds ${kindOf(value)}: a page is an object with its parameters.` };
      }
      const params: Record<string, string> = {};
      for (const [name, one] of Object.entries(value)) {
        if (typeof one !== 'string' && typeof one !== 'number') {
          return {
            problem: `pages['${pattern}'] has a page whose "${name}" is ${kindOf(one)}: give a text or a number.`,
          };
        }
        params[name] = String(one);
      }
      given.pages[pattern].push(params);
    }
  }
  for (const [address, content] of Object.entries(files as Record<string, unknown>)) {
    if (typeof content !== 'string' && !(content instanceof Uint8Array)) {
      const json = typeof content === 'object' && !(content instanceof Promise) ? ' (JSON.stringify makes one)' : '';
      return { problem: `files['${address}'] is ${kindOf(content)}: a file is its text${json} or its bytes.` };
    }
    given.files[address] = content;
  }
  for (const [name, text] of Object.entries(texts as Record<string, unknown>)) {
    if (typeof text !== 'string') return { problem: `texts['${name}'] is ${kindOf(text)}: a text is its Markdown.` };
    if (!/^(?!\.*\/)[^\\]+\.md$/.test(name) || /(^|\/)\.{0,2}\//.test(name)) {
      return { problem: `texts['${name}'] is no file of the content folder: name it as 'docs/start.md'.` };
    }
    given.texts[name] = text;
  }
  return { build: given };
};

/** Where an error came from: the place of a syntax error, else the first of its stack that is in one of the modules */
const placeOf = (error: unknown, modules: string[]): BuildFilePlace | undefined => {
  const { position, stack = '' } = Object(error) as { position?: BuildFilePlace | null; stack?: string };
  if (position?.file) return { file: position.file, line: position.line, column: position.column };
  for (const frame of stack.replaceAll('/', sep).split('\n')) {
    for (const file of modules) {
      const [, line, column] = /^:(\d+):(\d+)/.exec(frame.split(file)[1] ?? '') ?? [];
      if (line) return { file, line: Number(line), column: Number(column) };
    }
  }
  return undefined;
};

const [file, output] = process.argv.slice(2) as [string, string];
// The build ended, and with it what this is for
process.on('disconnect', () => process.exit(1));

const run = startRun({ patterns: new Map(), output });
const modules = modulesOf(file);
let result: Pick<RunResult, 'build' | 'problem' | 'thrown'> = {};
try {
  result = checked(((await import(pathToFileURL(file).href)) as { default?: unknown }).default);
} catch (error) {
  // As Bun prints it: with the lines of the file around it
  console.error(error);
  const at = placeOf(error, modules);
  result = { thrown: { message: error instanceof Error ? error.message : String(error), ...(at && { at }) } };
}
process.send!({ modules, patterns: run.patterns, ...result } satisfies RunResult, undefined, undefined, () =>
  process.exit(0),
);
