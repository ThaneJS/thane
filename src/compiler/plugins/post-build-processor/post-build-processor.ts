/**
 * Post-Build Processor — orchestrates file copying, compression, HTML templating,
 * dev server, page reloads, and console reporting after the bundler completes.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Metafile, Plugin } from '../../bundler.js';
import { PLUGIN_NAME, consoleColors, isInside, logger, refuseLinks } from '../../utils/index.js';
import { emptyFolder, fileLinkOutOf, ownsOutDir } from '../../cli/out-dir.js';
import type { BuildConfig } from '../../cli/types.js';
import type { BuildContext } from '../../types.js';
import type { HeadTag } from '../../../runtime/router-head.js';

import { mirrorChanges, recursivelyCopyAssetsIntoDist, watchFileForChanges, type CopySkip } from './file-copy.js';
import { gzipDistFiles } from './compression.js';
import { DevServer } from './dev-server.js';
import { printSizes } from './console-reporting.js';
import { renameSelectorsInHtml } from '../minification/selector-minifier.js';
import { minifyHTML } from '../minification/template-minifier.js';
import { routePages, routeTablesOf, type RoutePage } from '../router-typegen/route-head.js';
import { attributeValue } from '../../utils/html-attributes.js';
import { createBuildFileReader, type BuildFileOutput } from '../../build-file/build-file.js';
import { namedFiles } from '../../build-file/outputs.js';
import { preloadsOf, withModulePreloads } from './module-preloads.js';
import { listedAddress, MOST_PAGES, SITEMAP, sitemapOf } from './sitemap.js';
import type { HotUpdate } from '../../cli/hot-updates.js';
import { FALLBACK_PAGE, prerender, type PrerenderPage } from '../../cli/prerender/prerender.js';

const NAME = PLUGIN_NAME.POST_BUILD;

export interface PostBuildOptions extends BuildConfig {
  buildContext: BuildContext;
  /**
   * `thane dev`: the hot updates of a rebuild, sent to the open pages instead of a reload (null: reload).
   * The output folder is emptied before the first build only, so that the pages' chunks stay.
   */
  hotUpdates?: (() => Promise<HotUpdate[] | null>) | undefined;
}

export const PostBuildPlugin = (config: PostBuildOptions): Plugin => {
  const { outDir, isProd, serve, buildContext, hotUpdates } = config;
  const { projectRoot } = buildContext;
  /** The address of an output file: the build writes them into one folder */
  const addressOf = (output: string): string => `${config.base.replace(/\/$/, '')}/${path.basename(output)}`;

  // `thane dev`: the output files of earlier builds are kept, for the pages still open on them, in the project's
  // generated folder, under a name of the output folder's own
  const keptDir = hotUpdates
    ? path.join(
        projectRoot,
        '.thane',
        'dev',
        createHash('sha1').update(path.resolve(outDir)).digest('hex').slice(0, 12),
      )
    : undefined;
  if (keptDir) refuseLinks(projectRoot, keptDir);

  const devServer = new DevServer({ ...config, distDir: outDir, keptDir });
  /** What is watched for the server, each with the end of its watch */
  const watched = new Map<string, () => void>();

  /** The last build's output files with what each imports, and those of them that are the page's entry scripts */
  let builtOutputs: Metafile['outputs'] = {};
  let entryOutputs: string[] = [];
  /** Whether the last build wrote an output file of this name */
  const isBuilt = (name: string): boolean => Object.keys(builtOutputs).some((output) => path.basename(output) === name);
  /** The pages the last build wrote: those of the routes, or the one page of an app without routes */
  let writtenPages: PrerenderPage[] = [];
  /** The files the last build wrote for the app's build file, from the output folder */
  let writtenFiles: ReadonlyMap<string, string | Uint8Array> = new Map();
  /** What the build file said when they were written */
  let writtenFor: BuildFileOutput | null = null;

  /** The app's `src/build.ts`. In an app that is served, a change to what it was made from writes the pages again */
  const buildFile = createBuildFileReader({
    entryPoints: config.entryPoints,
    projectRoot,
    outDir,
    onChange: serve ? () => rewritePages('The build file runs again') : undefined,
  });

  /**
   * The output index.html: relay script (dev server), entry scripts, selector renames, minified in prod. The
   * entry scripts are named here and nowhere else: the output file of an entry has the hash of its content.
   */
  const renderIndexHtml = async (): Promise<string> => {
    const source = await fs.promises.readFile(config.inputHTMLFilePath, 'utf8');
    if (!/<\/head>/i.test(source)) {
      throw new Error(
        `${config.inputHTMLFilePath} has no </head>, and the build writes the app's script in front of it: ` +
          'give the page a <head>…</head>.',
      );
    }
    let html = serve && !isProd ? DevServer.injectBrowserRelayScript(source, devServer.currentBuild) : source;
    // One level deeper than </head>
    html = html.replace(/([ \t]*)(<\/head>)/i, (_, indent: string, close: string) => {
      const script = (output: string): string =>
        `${indent}  <script type="module" src="${attributeValue(addressOf(output))}"></script>\n`;
      return entryOutputs.map(script).join('') + indent + close;
    });
    if (buildContext.selectorMap) html = renameSelectorsInHtml(html, buildContext.selectorMap);
    return isProd ? minifyHTML(html) : html;
  };

  /**
   * `page` with the scripts it needs named in its head, for the browser to fetch beside the entry
   * (module-preloads.ts): the files the entry imports, and the file the route's component is loaded from with
   * the files that one imports. A build of one file has none to name, and its page is as it was.
   */
  const withPreloads = (page: string, component: string | null): string =>
    withModulePreloads(page, preloadsOf(builtOutputs, entryOutputs, component).map(addressOf));

  /** Writes a file of the output that has a folder of its own, and none outside the output folder */
  const writeOutput = async (name: string, content: string | Uint8Array): Promise<void> => {
    const file = path.join(outDir, name);
    if (!isInside(outDir, file)) throw new Error(`${name} is outside the output folder.`);
    refuseLinks(outDir, file);
    await fs.promises.mkdir(path.dirname(path.resolve(file)), { recursive: true });
    await fs.promises.writeFile(file, content);
  };

  /** The routes with parameters that the last build wrote no page for */
  let withoutPages: string[] = [];

  /** Every page of the routes, with the values that the app's build file gives those with parameters */
  const pagesOf = async (html: string, values: BuildFileOutput['pages']): Promise<RoutePage[]> => {
    const { tables } = await routeTablesOf(config.entryPoints, projectRoot);
    for (const { file, notes } of tables) {
      for (const note of notes) logger.verbose(`[route-head] ${path.basename(file)}: ${note}`);
    }
    const patterns = tables.flatMap(({ routes }) => routes.map((route) => route.path)).filter((p) => p.includes(':'));
    const unknown = Object.keys(values).find((pattern) => !patterns.includes(pattern));
    if (unknown !== undefined) {
      const own = patterns.length > 0 ? `The app has ${patterns.join(', ')}.` : 'The app has none.';
      throw new Error(`pages['${unknown}'] is no route with parameters. ${own}`);
    }
    withoutPages = patterns.filter((pattern) => !values[pattern]?.length);
    return tables.flatMap((table) => routePages(html, table, values));
  };

  /** The pages of the routes, and what the app's build file adds: pages for its values, and its files */
  const plannedOutput = async (
    html: string,
  ): Promise<{ own: BuildFileOutput | null; pages: RoutePage[]; files: typeof writtenFiles }> => {
    const own = await buildFile.read();
    if (!own) return { own, pages: isProd ? await pagesOf(html, {}) : [], files: new Map() };
    try {
      // Read in a development build too, which writes no page: what is wrong is said at once
      const pages = await pagesOf(isProd ? html : '', own.pages);
      if (own === writtenFor) return { own, pages: isProd ? pages : [], files: writtenFiles };
      const taken: [string, string][] = [
        ...Object.keys(builtOutputs).map((output): [string, string] => [path.basename(output), 'a script of the app']),
        ...pages.map(({ file, address }): [string, string] => [file, `the page ${address}`]),
      ];
      if (!pages.some(({ file }) => file === 'index.html')) taken.push(['index.html', 'the page of the app']);
      const { publicInputDir, assetsInputDir, assetsOutputDir } = config;
      const files = namedFiles(own.files, taken, outDir, [
        [publicInputDir, outDir],
        [assetsInputDir, assetsOutputDir],
      ]);
      return { own, pages: isProd ? pages : [], files };
    } catch (error) {
      throw new Error(`${own.name}: ${(error as Error).message}`);
    }
  };

  /**
   * Write the output's pages. A production build writes every static route's own page beside the root index.html
   * (`about/index.html`), and those of the routes with parameters that the app's build file has values for, with the
   * route's head in it, for crawlers and link-preview bots that do not run JavaScript; the root index.html gets the
   * head of `/`. Each page of a production build names its scripts (withPreloads): the root index.html those of `/`, as
   * it is that route's page, and the entry's alone in an app without one. The files of the build file come first: with
   * `--prerender` each page is then written again with the content the app shows on it, which it may load from them.
   */
  const writePages = async (): Promise<void> => {
    const html = await renderIndexHtml();
    let root = isProd ? withPreloads(html, null) : html;
    const { own, pages, files } = await plannedOutput(html);

    // Once for what the build file says: a rebuild that it has no part in leaves them
    if (files !== writtenFiles) {
      for (const [name, content] of files) await writeOutput(name, content);
      for (const name of writtenFiles.keys()) {
        if (!files.has(name)) await fs.promises.rm(path.join(outDir, name), { force: true });
      }
      if (files.size > 0) logger.info(NAME, `Wrote ${files.size} file(s) of the build file`);
      writtenFiles = files;
      writtenFor = own;
    }

    const routes: PrerenderPage[] = [];
    for (const { file, address, pattern, html: page, tags, component } of pages) {
      const pageHtml = withPreloads(page, component);
      const route = address === pattern ? '/' + file.replace(/\/?index\.html$/, '') : address;
      routes.push({ route, file, tags });
      if (file === 'index.html') root = pageHtml;
      else await writeOutput(file, pageHtml);
    }
    const ownPages = routes.filter(({ file }) => file !== 'index.html').length;
    if (ownPages > 0)
      logger.info(NAME, `Wrote ${ownPages} route page(s), each with its head, as an index.html of its own`);
    await fs.promises.writeFile(config.outputHTMLFilePath, root, 'utf8');
    const before = writtenPages;
    writtenPages = routes.length > 0 ? routes : [{ route: '/', file: 'index.html' }];
    const kept = new Set(writtenPages.map(({ file }) => file));
    // The page of a route that is gone
    for (const { file } of before) {
      if (file === 'index.html' || kept.has(file)) continue;
      await fs.promises.rm(path.join(outDir, file), { force: true });
    }
    if (!buildContext.prerender) return writeSitemap(pages);

    const { base } = config;
    const ownFallback = isOwnFile(FALLBACK_PAGE);
    const { written, notes, tags } = await prerender({ distDir: outDir, base, pages: writtenPages, ownFallback });
    for (const note of notes) logger.warn(NAME, `Prerender: ${note}`);
    logger.info(NAME, `Prerendered ${written.length} of ${writtenPages.length} page(s)`);
    await writeSitemap(pages, tags);
  };

  /** Whether the app has a file of its own for a name that the build would write: in its public folder, or its build file's */
  const isOwnFile = (name: string): boolean =>
    writtenFiles.has(name) || (!!config.publicInputDir && fs.existsSync(path.join(config.publicInputDir, name)));

  /**
   * Lists the pages that search engines are to find, for an app whose route table has a `siteUrl`. `tags` holds the
   * heads as the pages have them with the app on them, null for a page that shows another one; without it, a page's
   * head is what the route table says.
   */
  const writeSitemap = async (
    pages: readonly RoutePage[],
    tags: ReadonlyMap<string, readonly HeadTag[] | null> = new Map(),
  ): Promise<void> => {
    if (!pages.some((page) => page.own) || isOwnFile(SITEMAP)) return;
    const addresses = new Set<string>();
    for (const page of pages) {
      const head = tags.has(page.file) ? tags.get(page.file) : page.tags;
      const address = page.own && head && listedAddress(head, page.own);
      if (address) addresses.add(address);
    }
    if (addresses.size === 0) return;
    await writeOutput(SITEMAP, sitemapOf([...addresses]));
    const missing = withoutPages.length > 0 ? `, and none of ${withoutPages.join(', ')}: src/build.ts gives them` : '';
    logger.info(NAME, `Wrote ${SITEMAP} with ${addresses.size} of ${pages.length} page(s)${missing}`);
    if (addresses.size > MOST_PAGES) {
      logger.warn(NAME, `${SITEMAP} lists ${addresses.size} pages, and a search engine reads ${MOST_PAGES}.`);
    }
  };

  /** Empties the output folder, where it is the build's own to empty */
  const prepareOutDir = async (): Promise<void> => {
    if (!fs.existsSync(outDir)) return;
    if (config.emptyOutDir && (config.emptyOutside || ownsOutDir(outDir, projectRoot))) return emptyFolder(outDir);
    const link = await fileLinkOutOf(outDir);
    if (link) {
      throw new Error(`${link} is a link to a file outside the output folder, which a build writes into: remove it.`);
    }
    if (config.emptyOutDir && (await fs.promises.readdir(outDir)).length > 0) {
      logger.warn(
        NAME,
        `The output folder ${outDir} is outside the project, or is a link, and was not emptied: ` +
          'what earlier builds wrote stays in it. --empty-out-dir on the command line empties it.',
      );
    }
  };

  let publicIndexWarned = false;

  /** Copies the public folder and the assets, and has `thane dev` and `thane serve` watch them */
  const copyFolders = async (): Promise<void> => {
    const { publicInputDir, assetsInputDir, assetsOutputDir } = config;
    if (assetsOutputDir) refuseLinks(outDir, assetsOutputDir);
    if (publicInputDir && !publicIndexWarned && fs.existsSync(path.join(publicInputDir, 'index.html'))) {
      logger.warn(NAME, `${publicInputDir}/index.html is not copied: the build writes index.html from --html`);
      publicIndexWarned = true;
    }
    const folders: [from: string | undefined, to: string | undefined, skip?: CopySkip][] = [
      [publicInputDir, outDir, (relativePath) => relativePath === 'index.html' || isBuilt(relativePath)],
      [assetsInputDir, assetsOutputDir],
    ];
    const notCopied: string[] = [];
    for (const [from, to, skip] of folders) {
      if (!from || !to) continue;
      // Watched from before the copy: a change during it is copied after
      if (serve && !watched.has(to) && fs.existsSync(from)) {
        watched.set(
          to,
          mirrorChanges(from, to, () => devServer.reloadPages(), skip, projectRoot),
        );
      }
      // A link in a copied folder is followed inside the project only (file-copy.ts)
      notCopied.push(...(await recursivelyCopyAssetsIntoDist(from, to, skip, projectRoot)));
    }
    // A site that is deployed without one of its files is not the site that was built: _headers, a font
    if (notCopied.length > 0 && isProd && !serve) {
      throw new Error(`${notCopied.length} file(s) were not copied into ${outDir}:\n${notCopied.join('\n')}`);
    }
  };

  /** Writes the pages of the last build again, one time after the other, and has the open ones follow */
  let rewriting: Promise<void> = Promise.resolve();
  let disposed = false;
  const rewritePages = (why: string): void => {
    rewriting = rewriting.then(async () => {
      // Without a build that succeeded there is no page to write: the next one that does writes them
      if (Object.keys(builtOutputs).length === 0) return;
      console.info(consoleColors.blue, `${why}, reloading...`);
      try {
        await writePages();
        // The server was stopped meanwhile, and stays so
        if (disposed) return;
        // The first build may have failed on what is right now
        if (devServer.isStarted) devServer.reloadPages();
        else devServer.start();
      } catch (error) {
        logger.error(NAME, (error as Error).message);
      }
    });
  };

  /** Starts the server with the first build; the pages that are open on it follow each later one */
  const serveBuild = async (): Promise<void> => {
    if (!devServer.isStarted) devServer.start();
    else if (!isProd) {
      const updates = await hotUpdates?.();
      if (updates) devServer.hotUpdate(updates);
      else devServer.reloadPages();
    }
  };

  return {
    name: NAME,
    setup(build) {
      let emptiedOnce = false;

      build.onStart(async () => {
        // A folder that is served is emptied once: it holds the last build that succeeded until the next one has.
        // The bundler takes away the scripts that a later build does not write, and writePages the pages
        if (!serve || !emptiedOnce) await prepareOutDir();
        emptiedOnce = true;
        // Resolved: on Windows, Bun fails to make a folder that is there already when its path starts with `..`
        await fs.promises.mkdir(path.resolve(outDir), { recursive: true });
      });

      build.onEnd(async ({ metafile }) => {
        // The copies first, and none over a script: a file the build writes (index.html, a bundle, a route's page) wins
        if (metafile) builtOutputs = metafile.outputs;
        await copyFolders();
        if (metafile) {
          const outputs = Object.keys(builtOutputs);
          // Entry points arrive relative from a CLI flag and absolute from a config file, while the
          // metafile always reports them relative to the working directory: compare resolved paths.
          const entries = new Set(config.entryPoints.map((entry) => path.resolve(entry)));
          entryOutputs = outputs.filter((output) => {
            const { entryPoint } = builtOutputs[output]!;
            return entryPoint !== undefined && entries.has(path.resolve(entryPoint));
          });
          if (serve) {
            const inDist = (output: string): string => path.relative(outDir, output).replaceAll('\\', '/');
            // Every output is named by its content, but an entry and its source map without --hash-file-names
            const plain = new Set(config.hashFileNames ? [] : entryOutputs.flatMap((file) => [file, `${file}.map`]));
            devServer.namedByContent(outputs.filter((output) => !plain.has(output)).map(inDist));
            if (!isProd) devServer.built(outputs.map(inDist));
          }
          await writePages();
          if (config.useGzip) await gzipDistFiles(outDir, isProd);
          printSizes([...outputs.map((output) => path.basename(output)), 'index.html'], outDir, config.useGzip);
          if (serve) await serveBuild();
        }

        const { inputHTMLFilePath } = config;
        if (serve && !watched.has(inputHTMLFilePath)) {
          watched.set(
            inputHTMLFilePath,
            watchFileForChanges(inputHTMLFilePath, () => rewritePages('index.html changed')),
          );
        }
      });

      build.onDispose(() => {
        disposed = true;
        for (const end of watched.values()) end();
        watched.clear();
        buildFile.dispose();
        devServer.stop();
      });
    },
  };
};
