/**
 * `thane/check`: what `thane check` says of code that is in no project, for a tool that has the code as text: the
 * examples of a guide, what a coding agent has just written, a playground's server.
 *
 * The files are written into a folder of their own in the project's generated folder, `.thane/`, checked as an app is,
 * and taken away. None of the code is run, not even its `src/build.ts`.
 */
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { displayPath } from '../errors.js';
import { runCheck, type CheckDiagnostic } from '../cli/check.js';
import type { BuildConfig } from '../cli/types.js';
import { logger, refuseLinks } from '../utils/index.js';

export type { CheckDiagnostic };

export interface CheckOptions {
  /**
   * The modules the check starts from, `['src/main.ts']` when none are given. Each is an app of its own, so many
   * examples are checked in little more than the time of one. Those with a route table need a check each: its paths are
   * types, which all entries of a check share.
   */
  readonly entries?: readonly string[];
  /** The severities of the lint rules, as `lint` of `thane.config.json` has them: `{ THANE418: 'off' }` */
  readonly lint?: BuildConfig['lint'];
}

/** The `tsconfig.json` of an app that `thane init` makes */
const TSCONFIG = '{ "extends": "thane/tsconfig.json" }\n';

const problemOf = (files: Readonly<Record<string, unknown>>, entries: readonly string[]): string | undefined => {
  for (const name of Object.keys(files)) {
    const isPlain = !/^[/\\]|^[A-Za-z]:|\\/.test(name) && name.split('/').every((part) => !/^\.*$/.test(part));
    if (!isPlain) return `'${name}' is no file of a project: name it from the project's folder, as 'src/main.ts'.`;
  }
  const missing = entries.find((entry) => !(entry in files));
  if (missing === undefined) return undefined;
  return `The files have no '${missing}', which the check starts from: add it, or name the \`entries\`.`;
};

const check = async (
  files: Readonly<Record<string, string | Uint8Array>>,
  entries: readonly string[],
  lint: BuildConfig['lint'],
): Promise<CheckDiagnostic[]> => {
  const generated = resolve('.thane');
  refuseLinks(process.cwd(), generated);
  await mkdir(generated, { recursive: true });
  const root = await mkdtemp(join(generated, 'check-'));
  const level = logger.setLevel('silent');
  try {
    for (const [name, content] of Object.entries({ 'tsconfig.json': TSCONFIG, ...files })) {
      const file = join(root, name);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, content);
    }
    const publicInputDir = join(root, 'public');
    const found = await runCheck(
      {
        entryPoints: entries.map((entry) => join(root, entry)),
        projectRoot: root,
        outDir: join(root, 'dist'),
        publicInputDir: existsSync(publicInputDir) ? publicInputDir : undefined,
        isProd: false,
        serve: false,
        prerender: false,
        base: '/',
        splitting: true,
        define: { 'import.meta.env': '{}' },
        lint,
      },
      { check: 'code', apart: entries.length > 1 },
    );
    const folders = [`${displayPath(root)}/`, `${root.replaceAll('\\', '/')}/`, join(root, '/')];
    const named = (text: string): string => folders.reduce((left, folder) => left.replaceAll(folder, ''), text);
    return found.map((one) => ({ ...one, file: one.file && named(one.file), message: named(one.message) }));
  } finally {
    logger.setLevel(level);
    await rm(root, { recursive: true, force: true });
  }
};

/** The check that runs, which the next one waits for: the parts of a build report to one place */
let running: Promise<unknown> = Promise.resolve();

/**
 * What `thane check --json` says of an app of these files, by their paths from the project's folder: errors and
 * warnings, by file and line. None for code that is right.
 *
 *     const found = await checkFiles({ 'src/main.ts': code });
 */
export const checkFiles = async (
  files: { readonly [file: string]: string | Uint8Array },
  { entries = ['src/main.ts'], lint = {} }: CheckOptions = {},
): Promise<CheckDiagnostic[]> => {
  const problem = problemOf(files, entries);
  if (problem) throw new Error(problem);
  const run = running.then(() => check(files, entries, lint));
  running = run.catch(() => undefined);
  return run;
};
