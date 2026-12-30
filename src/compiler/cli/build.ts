/**
 * Thane Build Runner
 */

import { bundle, createBundler, formatMessages, type BundleOptions, type Message, type Plugin } from '../bundler.js';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import type { BuildConfig } from './types.js';
import type { BuildContext } from '../types.js';
import { ReportedFailure, displayPath, reportedCount } from '../errors.js';
import {
  ansi,
  consoleColors,
  createBuildContext,
  logger,
  projectRootWarning,
  resolveProjectRoot,
  supportsColor,
  refuseLinks,
} from '../utils/index.js';

import { TSCTypeCheckerPlugin, TypesEndPlugin } from '../plugins/tsc-type-checker/tsc-type-checker.js';
import { createTypeSource, type TypeSource } from '../utils/callee-kinds.js';
import { ComponentPrecompilerPlugin } from '../plugins/component-precompiler/component-precompiler.js';
import { ThaneLinterPlugin } from '../plugins/thane-linter/thane-linter.js';
import { GlobalCSSBundlerPlugin } from '../plugins/global-css-bundler/global-css-bundler.js';
import { MinificationPlugin } from '../plugins/minification/minification.js';
import { PostBuildPlugin } from '../plugins/post-build-processor/post-build-processor.js';
import { ContentPlugin } from '../content/plugin.js';
import {
  BuildFileError,
  createBuildFileReader,
  findBuildFile,
  type BuildFileReader,
} from '../build-file/build-file.js';
import {
  DATA_FOLDER,
  contentEntries,
  createContentSource,
  type Content,
  type ContentSource,
} from '../content/content.js';
import { routeTablesOf } from '../plugins/router-typegen/route-head.js';
import { listFeaturesOf, type ListFeatures } from '../plugins/reactive-binding-compiler/list-features.js';
import { createHotState } from '../plugins/component-precompiler/hot-modules.js';
import { outDirProblem } from './out-dir.js';
import { buildHotUpdates } from './hot-updates.js';

/**
 * `--analyze`: the bundler's metafile, written after every build and rebuild into the project's `.thane`.
 * It names every source file of the project, so it is not written into the folder that is deployed.
 */
export const AnalyzePlugin = (projectRoot: string): Plugin => ({
  name: 'analyze',
  setup(build) {
    build.onEnd(async (result) => {
      if (!result.metafile) return;
      const metafilePath = join(projectRoot, '.thane', 'metafile.json');
      refuseLinks(projectRoot, metafilePath);
      await mkdir(dirname(metafilePath), { recursive: true });
      await writeFile(metafilePath, JSON.stringify(result.metafile, null, 2), 'utf8');
      console.info(consoleColors.blue, `📊 Metafile written to ${metafilePath}`);
    });
  },
});

/**
 * The line of the file as written that reads `lineText`, when there is one such line. The bundler counts the
 * lines of the code it was given, which for a component file is what the compiler made of it: the same
 * statement, some lines further down.
 */
export const lineAsWritten = (file: string, lineText: string): number | null => {
  let lines: string[];
  try {
    lines = readFileSync(file, 'utf8').split(/\r?\n/);
  } catch {
    return null;
  }
  const first = lines.indexOf(lineText);
  return first !== -1 && lines.indexOf(lineText, first + 1) === -1 ? first + 1 : null;
};

/** An error of the bundler's own, at the line its statement has in the file as written */
const asWritten = (error: Message): Message => {
  if (!error.location) return error;
  const line = lineAsWritten(resolve(error.location.file), error.location.lineText);
  return line === null ? error : { ...error, location: { ...error.location, line } };
};

/** How many errors a failed build has: one that a plugin gives for a whole check says how many it stands for */
const errorCount = (errors: readonly { detail?: unknown }[]): number =>
  errors.reduce((sum, { detail }) => sum + (reportedCount(detail) ?? 1), 0);

/**
 * What a failed build says at its end. The compiler's plugins print their diagnostics as they find them, and
 * the bundler prints nothing, so each is shown once. This prints the errors that are the bundler's own (an
 * import that does not resolve, a syntax error), which nothing has shown yet, and then one line that counts the
 * build's errors. It runs after every build of `thane dev` too.
 */
const ReportPlugin = (): Plugin => ({
  name: 'report',
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length === 0) return;
      const unprinted = result.errors.filter((error) => reportedCount(error.detail) === null);
      if (unprinted.length > 0) {
        const shown = formatMessages(unprinted.map(asWritten), { color: supportsColor, displayPath });
        console.error(shown.join('\n'));
      }
      const count = errorCount(result.errors);
      console.error(`${ansi.red}Build failed with ${count} error${count === 1 ? '' : 's'}.${ansi.reset}`);
    });
  },
});

/** What a build and a check both read of a config */
export type ProjectConfig = Pick<
  BuildConfig,
  | 'entryPoints'
  | 'projectRoot'
  | 'outDir'
  | 'publicInputDir'
  | 'assetsInputDir'
  | 'assetsOutputDir'
  | 'isProd'
  | 'serve'
  | 'prerender'
  | 'base'
  | 'define'
  | 'lint'
>;

/** What a check is of: a `project` on the disk, or `code` that somebody else may have written, of which it runs none */
export type Check = 'project' | 'code';

/**
 * The texts that the app's build file gives. A build runs the file in any case. A check runs it when it has some, as
 * nothing else says which there are
 */
export const textsOf = async (
  buildFile: BuildFileReader,
  entryPoints: string[],
  check: Check | undefined,
): Promise<Readonly<Record<string, string>>> => {
  const file = check && findBuildFile(entryPoints);
  if (check && !(file && /\btexts\b/.test(readFileSync(file, 'utf8')))) return {};
  if (file && check === 'code') {
    const why = 'has `texts`, and this check runs no code: give each as a file of its own, `content/docs/start.md`.';
    throw new BuildFileError(`${displayPath(file)} ${why}`, { file });
  }
  return (await buildFile.read())?.texts ?? {};
};

/** The addresses of the files that it gives, for a link to one of them; null in a check that runs no code */
const givenFiles = async (
  buildFile: BuildFileReader,
  entryPoints: string[],
  check: Check | undefined,
): Promise<ReadonlySet<string> | null> => {
  if (check === 'code') return findBuildFile(entryPoints) ? null : new Set();
  return new Set(Object.keys((await buildFile.read())?.files ?? {}));
};

/**
 * What a build and a check make before the bundler runs: the project the entry belongs to, its build context, and
 * the source of types its plugins share. An entry that is not there stops both.
 */
export const prepareBuild = async (
  config: ProjectConfig,
  check?: Check,
): Promise<{ projectRoot: string; buildContext: BuildContext; types: TypeSource; content: ContentSource }> => {
  for (const entry of config.entryPoints) {
    const resolved = resolve(entry);
    if (!existsSync(resolved)) {
      const isDefault = entry === './src/main.ts';
      if (isDefault) {
        throw new Error(
          `Default entry file not found: './src/main.ts'. ` +
            `Either create src/main.ts or specify a custom entry with --entry <path>.`,
        );
      }
      throw new Error(`Entry file not found: '${entry}'. Ensure the --entry path is correct.`);
    }
  }

  const firstEntry = config.entryPoints[0];
  const projectRoot = config.projectRoot ?? (firstEntry ? resolveProjectRoot(firstEntry) : process.cwd());
  const rootWarning = config.projectRoot ? null : projectRootWarning(projectRoot);
  if (rootWarning) logger.warn('build', rootWarning);
  // Code that is checked by itself knows nothing of the project it is checked in
  const buildContext = await createBuildContext(projectRoot, check === 'code' ? projectRoot : undefined);
  buildContext.lint = config.lint;
  // A file with an error does not end a check: the files it imports are read too
  buildContext.keepGoing = check !== undefined;
  buildContext.prerender = config.isProd && config.prerender;
  // What a called name is by its type: the type check gives it each build's program, and the linter and the
  // component compiler ask it, for the build's hot updates too
  const types = createTypeSource();
  buildContext.types = types;
  const { entryPoints, isProd, base, publicInputDir, assetsInputDir, assetsOutputDir, outDir } = config;
  const buildFile = createBuildFileReader({ entryPoints, projectRoot, outDir, watch: config.serve, quiet: !!check });
  buildContext.buildFile = buildFile;
  const content = createContentSource({
    projectRoot,
    entryPoints,
    made: () => textsOf(buildFile, entryPoints, check),
    given: () => givenFiles(buildFile, entryPoints, check),
    isProd,
    base,
    copied: [
      ...(publicInputDir ? [{ folder: publicInputDir, address: '/' }] : []),
      ...(assetsInputDir && assetsOutputDir
        ? [{ folder: assetsInputDir, address: `/${relative(outDir, assetsOutputDir).replaceAll('\\', '/')}/` }]
        : []),
    ],
  });
  buildContext.content = content;
  return { projectRoot, buildContext, types, content };
};

/**
 * The runtime's build constants. A production build leaves out the development checks (a cycle of signals), and
 * the parts of the router its route tables do not use. A development build, and a check, keep them all, so a
 * head field added while `thane dev` runs works at once. So does a production build that `thane serve` rebuilds,
 * whose compiler does not read the lists again: the parts are there for what is added while it runs.
 */
export const buildDefines = (
  config: ProjectConfig,
  written?: Awaited<ReturnType<typeof routeTablesOf>>,
  readLists?: ListFeatures,
  content?: Content | null,
): Record<string, string> => {
  const once = config.isProd && !config.serve;
  const routeTables = once ? written : undefined;
  const lists = once ? readLists : undefined;
  return {
    ...config.define,
    __THANE_DEV__: String(!config.isProd),
    // What takes a prerendered page over, which only a production build that prerenders holds. A development
    // build is not minified: given `false` it would keep the code of the branches that are never taken and drop
    // the names that code uses. It gets a name nothing sets instead, which is off when the page runs.
    __THANE_PRERENDER__: config.isProd ? String(config.prerender) : 'globalThis.__THANE_PRERENDER__',
    // The router's head renderer, left out when the routes use no head field but `title`
    __THANE_HEAD__: String(!!content || (routeTables?.usesHead ?? true)),
    // The router's guard and redirect step, left out when no route has canEnter or redirectTo
    __THANE_GUARDS__: String(routeTables?.usesGuards ?? true),
    // The router's link handling, left out when no template (nor index.html) has a plain <a href>
    __THANE_LINKS__: String(!!content || (routeTables?.usesLinks ?? true)),
    // The folder of the texts' files, for an app that shows them, and what an article adds to the head
    __THANE_CONTENT__: content ? JSON.stringify(`${config.base.replace(/\/$/, '')}/${DATA_FOLDER}/`) : 'false',
    // Typed search values (route.search, and search values in href() and navigate()), left out without a schema
    __THANE_SEARCH__: String(routeTables?.usesSearch ?? true),
    // Matching `/docs/*`, left out when no route has a whole folder of addresses
    __THANE_FOLDERS__: String(routeTables?.usesFolders ?? true),
    // The router's wait for a view transition before it swaps two pages, left out when no module imports viewTransition
    __THANE_TRANSITIONS__: String(routeTables?.usesTransitions ?? true),
    // What the router shows while a page is on its way, left out when the table says `loading: false` or no page loads
    // its data, and the bar of it, left out when the app has a loading page of its own. A visitor sees the
    // difference, so every build decides it alike, a development build too
    __THANE_LOADING__: String(written?.usesLoading ?? true),
    __THANE_LOADING_BAR__: String(written?.usesLoadingBar ?? true),
    // The lists' code that keeps each row's position, left out when no `repeat()` row has an index
    __THANE_ROW_INDEX__: String(lists?.rowIndex ?? true),
    // The lists' code for a key function, left out when every list's key is a property's name
    __THANE_KEY_FUNCTIONS__: String(lists?.keyFunctions ?? true),
    // What a component does to stand in a row of its own, left out when every row is a template
    __THANE_COMPONENT_ROWS__: String(lists?.componentRows ?? true),
  };
};

export async function runBuild(config: BuildConfig): Promise<void> {
  const startTime = performance.now();
  const { projectRoot, buildContext, types, content } = await prepareBuild(config);
  // Before anything is written or emptied
  const outDir = outDirProblem(config, projectRoot);
  if (outDir) throw new Error(outDir);
  const environment = config.isProd ? 'prod' : 'dev';

  console.info(consoleColors.blue, `Running ${environment} build...`);

  // Templates, stylesheets and selectors are minified by the compiler as it emits them (see
  // plugins/minification); the bundler minifies the JavaScript. Nothing edits the emitted files.
  buildContext.minify = config.isProd;
  buildContext.once = config.isProd && !config.serve;
  // `thane dev` swaps a changed component file in the open page instead of reloading it
  if (config.serve && !config.isProd) buildContext.hot = createHotState();

  // A production build reads the app's lists before it starts, and the compiler checks each list against it. One
  // that `thane serve` rebuilds keeps all of the lists' code: a change may add a list that needs what was left out
  /** What the app is made of: what its entry reaches, and the components of its texts */
  const entries = async (): Promise<string[]> => [...config.entryPoints, ...contentEntries(await content.read())];
  if (config.isProd && !config.serve) buildContext.lists = await listFeaturesOf(await entries(), projectRoot);
  // The constants of the build that runs, read again for each build of an app that is served
  let define: Record<string, string> = {};
  const readDefine = async (): Promise<Record<string, string>> => {
    const written = await routeTablesOf(await entries(), projectRoot, config.inputHTMLFilePath);
    define = buildDefines(config, written, buildContext.lists, await content.read());
    onPage ??= JSON.stringify(define);
    return define;
  };
  // Those that the open pages of `thane dev` have: their router stays through a hot update, so others are a reload
  let onPage: string | undefined;
  const hotUpdates = async (): ReturnType<typeof buildHotUpdates> => {
    const now = JSON.stringify(define);
    const isSame = onPage === now;
    onPage = now;
    return isSame ? buildHotUpdates({ buildContext, define }) : null;
  };

  /** Builds the app that is served once more, for a change to what no module holds */
  let buildAgain: (() => void) | undefined;
  const plugins = [
    ContentPlugin(content, { context: buildContext }),
    TSCTypeCheckerPlugin({
      strict: config.strictTypeCheck,
      projectRoot,
      types,
      content,
      severities: config.lint,
      entryPoints: config.entryPoints,
    }),
    ThaneLinterPlugin({ severities: config.lint, types, context: buildContext }),
    ComponentPrecompilerPlugin(buildContext),
    GlobalCSSBundlerPlugin({
      minify: config.isProd,
      hot: buildContext.hot,
    }),
    ...(config.isProd
      ? [
          MinificationPlugin(buildContext, {
            htmlPath: config.inputHTMLFilePath,
            outDir: config.outDir,
            entryPoints: config.entryPoints,
          }),
        ]
      : []),
    PostBuildPlugin({
      ...config,
      buildContext,
      hotUpdates: buildContext.hot ? hotUpdates : undefined,
      buildAgain: () => buildAgain?.(),
    }),
    ...(config.analyze ? [AnalyzePlugin(projectRoot)] : []),
    ReportPlugin(),
    TypesEndPlugin(types),
  ];

  // Console and debugger statements are dropped in production builds only.
  const prodDrop: ('console' | 'debugger')[] = [];
  if (config.dropConsole) prodDrop.push('console');
  if (config.dropDebugger) prodDrop.push('debugger');

  // The plugins print their diagnostics, and ReportPlugin what is left: nothing is shown twice
  const buildConfig: BundleOptions = {
    entryPoints: config.entryPoints,
    outdir: config.outDir,
    splitting: config.splitting,
    sourcemap: config.sourcemap,
    hashEntryNames: config.hashFileNames,
    legalComments: config.legalComments,
    define: readDefine,
    minify: config.isProd,
    ...(config.isProd && prodDrop.length > 0 && { drop: prodDrop }),
    plugins,
  };

  try {
    if (!config.serve) {
      await bundle(buildConfig);
      console.info(consoleColors.green, `\n⏱️  Build completed in ${(performance.now() - startTime).toFixed(2)}ms`);
    } else {
      const bundler = createBundler(buildConfig);
      buildAgain = () => bundler.buildAgain();
      // The output folder may lie in the project: what the build writes into it starts no build
      await bundler.watch({
        root: projectRoot,
        ignored: [config.outDir],
        // Each of its files may be shown by the app, or linked to
        folder: async () => (await content.read())?.folder,
      });
      console.info(consoleColors.blue, 'Watching for changes...');

      // Graceful shutdown: the watcher is disposed on SIGINT/SIGTERM, without process.exit(), so that the
      // registered cleanup handlers (beforeExit, close callbacks) run naturally.
      let shuttingDown = false;
      const shutdown = () => {
        if (shuttingDown) return; // guard against duplicate signals
        shuttingDown = true;
        bundler.dispose().catch(() => {
          /* ignore dispose errors during shutdown */
        });
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    }
  } catch (err) {
    // A failed build has been printed, error by error and with its count: the failure lists the errors again
    // for whoever called, and the CLI adds nothing
    const errors = (err as { errors?: { detail?: unknown }[] }).errors;
    const message = `Build failed: ${err instanceof Error ? err.message : err}`;
    if (!Array.isArray(errors)) throw new Error(message);
    throw new ReportedFailure(message, errorCount(errors));
  }
}
