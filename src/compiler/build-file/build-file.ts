/**
 * An app's build file as a build uses it: found beside the entry, run in a Bun of its own (run.ts), and what it says
 * kept until something it was made from changes (`thane dev`, `thane serve`).
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { displayPath } from '../errors.js';
import { isInside, logger, upwards } from '../utils/index.js';
import { watchFolder } from '../plugins/post-build-processor/file-copy.js';
import type { RunResult } from './run.js';
import { isNoSource, sourcesIn } from './shared.js';

/** What a build file says, with its name for a message */
export type BuildFileOutput = NonNullable<RunResult['build']> & { name: string };

export interface BuildFileOptions {
  entryPoints: string[];
  projectRoot: string;
  outDir: string;
  /** Called when the build file, a module it imports, or a file it read has changed. Without it nothing is watched */
  onChange?: (() => void) | undefined;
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
const runBuildFile = async (file: string, projectRoot: string, output: string): Promise<RunResult> => {
  // `run.js` of the built package; the tests run the sources
  const runner = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './run.ts' : './run.js', import.meta.url));
  let result: RunResult | undefined;
  const child = Bun.spawn({
    // Nothing is installed because a build file names it
    cmd: [process.execPath, '--no-install', runner, file, output],
    cwd: projectRoot,
    stdio: ['ignore', 'inherit', 'inherit'],
    serialization: 'advanced',
    windowsHide: true,
    ipc: (message: RunResult) => void (result = message),
  });
  const code = await child.exited;
  return (
    result ?? { modules: [file], patterns: [], problem: `ended with the code ${code} before it said what to write.` }
  );
};

export interface BuildFileReader {
  /**
   * What the build file says now, or null in an app without one. It is run again only after a change: until then the
   * answer is the same object
   */
  read(): Promise<BuildFileOutput | null>;
  dispose(): void;
}

export const createBuildFileReader = (options: BuildFileOptions): BuildFileReader => {
  const { entryPoints, projectRoot, outDir, onChange } = options;
  const output = isInside(projectRoot, outDir) ? relative(projectRoot, resolve(outDir)).replaceAll('\\', '/') : '';
  let last: { file: string; output: Promise<BuildFileOutput> } | undefined;
  let watches: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  /** Files saved together are one change */
  const changed = (): void => {
    last = undefined;
    clearTimeout(timer);
    timer = setTimeout(() => onChange?.(), 50);
  };

  const endWatches = (): void => {
    for (const end of watches) end();
    watches = [];
  };

  /** Watches what a run was made from: its modules, by their folders, and the folders its patterns look into */
  const watch = ({ modules, patterns }: RunResult): void => {
    endWatches();
    if (!onChange || disposed) return;
    for (const [folder, files] of Map.groupBy(modules, (module) => dirname(module))) {
      const names = new Set(files.map((file) => basename(file)));
      watches.push(watchFolder(folder, false, (name) => names.has(name) && changed()));
    }
    for (const pattern of new Set(patterns)) {
      // What stands in front of the pattern's first special character, up to a slash, is a folder
      const start = resolve(projectRoot, pattern.replace(/[*?[{!\\][^]*$/, '').replace(/[^/]*$/, ''));
      // One that is not there yet is seen from the nearest above it
      const folder = upwards(start).find((one) => existsSync(one))!;
      const glob = new Bun.Glob(pattern);
      const found = sourcesIn(projectRoot, pattern, output).join();
      watches.push(
        watchFolder(folder, true, (name) => {
          const file = relative(projectRoot, join(folder, name)).replaceAll('\\', '/');
          if (isNoSource(file, output)) return;
          // A folder that is moved is one event, and none for each file in it
          if (glob.match(file) || (!extname(name) && sourcesIn(projectRoot, pattern, output).join() !== found))
            changed();
        }),
      );
    }
  };

  const outputOf = async (file: string): Promise<BuildFileOutput> => {
    const result = await runBuildFile(file, projectRoot, output);
    // The watches of the run before stay until this one has ended. What they see meanwhile starts another
    if (last?.file === file) watch(result);
    const { build, problem } = result;
    const name = displayPath(file);
    if (build) return { ...build, name };
    throw new Error(problem ? `${name} ${problem}` : `${name} threw an error, which is printed above.`);
  };

  return {
    async read() {
      const file = findBuildFile(entryPoints);
      if (!file) {
        last = undefined;
        // One that is added later is run then
        if (watches.length === 0 && entryPoints[0])
          watch({ modules: [resolve(dirname(entryPoints[0]), BUILD_FILE)], patterns: [] });
        return null;
      }
      if (last?.file !== file) last = { file, output: outputOf(file) };
      return last.output;
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      endWatches();
    },
  };
};
