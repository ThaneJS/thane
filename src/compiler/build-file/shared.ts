/** What the program that runs a build file (run.ts) shares with the module the file imports (index.ts) */

export interface BuildRun {
  /** Every pattern the build file has given `filesIn()`, with the files it found */
  readonly patterns: Map<string, readonly string[]>;
  /** The output folder from the project's, with forward slashes, or '' when it lies outside */
  readonly output: string;
}

/** On `globalThis`, as the build file may load `thane/build` from another copy of Thane than the one that runs it */
const BUILD_RUN = Symbol.for('thane.build-run');
const holder = globalThis as { [BUILD_RUN]?: BuildRun };

export const startRun = (run: BuildRun): BuildRun => (holder[BUILD_RUN] = run);
export const currentRun = (): BuildRun | undefined => holder[BUILD_RUN];

/** Whether a file is none of the project's sources: a package's, a hidden one, or one that a build wrote */
export const isNoSource = (file: string, output: string): boolean =>
  /(^|\/)(node_modules|\.[^/.][^/]*)(\/|$)/.test(file) || (output !== '' && `${file}/`.startsWith(output + '/'));

/** The sources in `folder` that match a pattern, from that folder and with forward slashes, in their order */
export const sourcesIn = (folder: string, pattern: string, output: string): string[] =>
  [...new Bun.Glob(pattern).scanSync({ cwd: folder, onlyFiles: true })]
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => !isNoSource(file, output))
    .sort((a, b) => (a < b ? -1 : 1));
