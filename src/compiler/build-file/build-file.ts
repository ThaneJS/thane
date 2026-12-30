/**
 * An app's build file as a build uses it: found beside the entry, run in a Bun of its own (run.ts), and what it says
 * kept until something it was made from changes (`thane dev`, `thane serve`).
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { displayPath } from '../errors.js';
import { isInside, logger, upwards } from '../utils/index.js';
import { watchFolder } from '../plugins/post-build-processor/file-copy.js';
import type { BuildFilePlace, RunResult } from './run.js';
import { isNoSource, sourcesIn } from './shared.js';

/** What a build file says, with its name for a message */
export type BuildFileOutput = NonNullable<RunResult['build']> & { name: string };

export interface BuildFileOptions {
  entryPoints: string[];
  projectRoot: string;
  outDir: string;
  /** Whether what it is made from is watched (`thane dev`, `thane serve`) */
  watch: boolean;
  /** Whether it prints nothing: a check has what it threw in its own report */
  quiet?: boolean;
}

/** A build file that did not say what to write */
export class BuildFileError extends Error {
  constructor(
    message: string,
    /** Where it threw, or the file as a whole */
    readonly at: Partial<BuildFilePlace> & { file: string },
  ) {
    super(message);
  }
}

/** The build file's name, beside the entry */
const BUILD_FILE = 'build.ts';

/** The app's build file: `build.ts` beside the first entry, when it imports `thane/build` */
export const findBuildFile = (entryPoints: string[]): string | undefined => {
  const [entry] = entryPoints;
  if (!entry) return undefined;
  const file = join(dirname(resolve(entry)), BUILD_FILE);
  if (file === resolve(entry) || !existsSync(file)) return undefined;
  const source = readFileSync(file, 'utf8');
  if (/['"]thane\/build['"]/.test(source)) return file;
  // It may be another module of the app that has this name. One that exports a build of its own is a mistake
  if (/^\s*export\s+default\b/m.test(source)) {
    logger.warn('build-file', `${displayPath(file)} is not run: a build file imports defineBuild from 'thane/build'.`);
  }
  return undefined;
};

/** Runs the build file once */
const runBuildFile = async (
  file: string,
  { projectRoot, output, quiet }: { projectRoot: string; output: string; quiet: boolean },
): Promise<RunResult> => {
  // `run.js` of the built package; the tests run the sources
  const runner = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './run.ts' : './run.js', import.meta.url));
  let result: RunResult | undefined;
  const child = Bun.spawn({
    // Nothing is installed because a build file names it
    cmd: [process.execPath, '--no-install', runner, file, output],
    cwd: projectRoot,
    stdio: quiet ? ['ignore', 'ignore', 'ignore'] : ['ignore', 'inherit', 'inherit'],
    serialization: 'advanced',
    windowsHide: true,
    ipc: (message: RunResult) => void (result = message),
  });
  const code = await child.exited;
  return (
    result ?? {
      modules: [file],
      patterns: new Map(),
      problem: `ended with the code ${code} before it said what to write.`,
    }
  );
};

export interface BuildFileReader {
  /**
   * What the build file says now, or null in an app without one. It is run again only after a change: until then the
   * answer is the same object
   */
  read(): Promise<BuildFileOutput | null>;
  /** Called when the build file, a module it imports, or a file it read has changed: with what it said before */
  onChange(listener: (before: BuildFileOutput | null) => void): void;
  dispose(): void;
}

export const createBuildFileReader = (options: BuildFileOptions): BuildFileReader => {
  const { entryPoints, projectRoot, outDir, quiet = false } = options;
  let listener: ((before: BuildFileOutput | null) => void) | undefined;
  /** What the last run that ended well said */
  let said: BuildFileOutput | null = null;
  const output = isInside(projectRoot, outDir) ? relative(projectRoot, resolve(outDir)).replaceAll('\\', '/') : '';
  let last: { file: string; output: Promise<BuildFileOutput> } | undefined;
  let watches: (() => void)[] = [];
  /** What the watches are of, and the files that each pattern found in the last run */
  let watched = '';
  let found: RunResult['patterns'] = new Map();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  /** The files that have changed, as they were found then */
  const states = new Map<string, string>();

  /**
   * What the last run said is out of date from the first event on: a text that a build file reads starts a build of its
   * own. A save is several events, and files saved together are one change
   */
  const changed = (file: string): void => {
    const stat = statSync(file, { throwIfNoEntry: false });
    const state = `${stat?.mtimeMs}/${stat?.size}`;
    if (states.get(file) === state) return;
    states.set(file, state);
    last = undefined;
    clearTimeout(timer);
    timer = setTimeout(() => listener?.(said), 50);
  };

  const endWatches = (): void => {
    for (const end of watches) end();
    watches = [];
    watched = '';
  };

  /** Watches what a run was made from: its modules, by their folders, and the folders its patterns look into */
  const watch = ({ modules, patterns }: Pick<RunResult, 'modules' | 'patterns'>): void => {
    if (!options.watch || disposed) return;
    found = patterns;
    const folders = Map.groupBy(modules, (module) => dirname(module));
    const starts = [...patterns.keys()].map((pattern) => {
      // What stands in front of the pattern's first special character, up to a slash, is a folder
      const start = resolve(projectRoot, pattern.replace(/[*?[{!\\][^]*$/, '').replace(/[^/]*$/, ''));
      // One that is not there yet is seen from the nearest above it
      return { pattern, folder: upwards(start).find((one) => existsSync(one))! };
    });
    // The watches of the run before stay where it was made from the same, in the same folders: a folder that was put in
    // the place of another is not watched by them
    const which = [...folders.keys(), ...starts.map(({ folder }) => folder)].map((folder) => {
      const stat = statSync(folder, { throwIfNoEntry: false });
      return [folder, stat?.ino, stat?.birthtimeMs];
    });
    const now = JSON.stringify([modules, [...patterns.keys()], which]);
    if (now === watched) return;
    endWatches();
    watched = now;
    for (const [folder, files] of folders) {
      const names = new Set(files.map((file) => basename(file)));
      watches.push(watchFolder(folder, false, (name) => names.has(name) && changed(join(folder, name)), 0));
    }
    for (const { pattern, folder } of starts) {
      const glob = new Bun.Glob(pattern);
      const isAnother = (): boolean =>
        sourcesIn(projectRoot, pattern, output).join() !== (found.get(pattern) ?? []).join();
      watches.push(
        watchFolder(
          folder,
          true,
          (name) => {
            const file = relative(projectRoot, join(folder, name)).replaceAll('\\', '/');
            if (isNoSource(file, output)) return;
            // A folder that is moved is one event, and none for each file in it
            if (glob.match(file) || (!extname(name) && isAnother())) changed(join(folder, name));
          },
          0,
        ),
      );
    }
  };

  const outputOf = async (file: string): Promise<BuildFileOutput> => {
    const result = await runBuildFile(file, { projectRoot, output, quiet });
    // The watches of the run before stay until this one has ended. What they see meanwhile starts another
    if (last?.file === file) watch(result);
    const { build, problem, thrown } = result;
    const name = displayPath(file);
    if (build) return (said = { ...build, name });
    const says =
      problem ?? (quiet && thrown ? `threw an error: ${thrown.message}` : 'threw an error, which is printed above.');
    throw new BuildFileError(`${name} ${says}`, thrown?.at ?? { file });
  };

  return {
    async read() {
      const file = findBuildFile(entryPoints);
      if (!file) {
        last = undefined;
        said = null;
        // One that is added later is run then
        if (watches.length === 0 && entryPoints[0])
          watch({ modules: [resolve(dirname(entryPoints[0]), BUILD_FILE)], patterns: new Map() });
        return null;
      }
      if (last?.file !== file) last = { file, output: outputOf(file) };
      return last.output;
    },
    onChange(given) {
      listener = given;
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      endWatches();
    },
  };
};
