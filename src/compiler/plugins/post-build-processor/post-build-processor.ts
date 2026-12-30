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
import { routePages, routeTablesOf, type RoutePage, type RouteTableHead } from '../router-typegen/route-head.js';
import { attributeValue } from '../../utils/html-attributes.js';
import { hasParameters, paramsAt } from '../../utils/route-patterns.js';
import { createBuildFileReader, type BuildFileOutput } from '../../build-file/build-file.js';
import { namedFiles } from '../../build-file/outputs.js';
import { preloadsOf, withModulePreloads } from './module-preloads.js';
import { listedAddress, MOST_PAGES, ROBOTS, robotsOf, SITEMAP, sitemapOf } from './sitemap.js';
import { withReaderLinks } from './reader-links.js';
import type { Content } from '../../content/content.js';
import {
  dataFiles,
  FEED,
  LLMS,
  readerFiles,
  recordOf,
  siteNames,
  type SiteFiles,
  type SiteNames,
} from '../../content/site-files.js';
import { articleHead } from '../../../runtime/article-head.js';
import type { HotUpdate } from '../../cli/hot-updates.js';
import { FALLBACK_PAGE, prerender, type PrerenderPage, type PrerenderResult } from '../../cli/prerender/prerender.js';

const NAME = PLUGIN_NAME.POST_BUILD;

/** Whether a file has the content it had: a build file makes its bytes anew with each run */
const isSame = (before: string | Uint8Array | undefined, now: string | Uint8Array): boolean =>
  before === now || (before instanceof Uint8Array && now instanceof Uint8Array && Buffer.compare(before, now) === 0);

export interface PostBuildOptions extends BuildConfig {
  buildContext: BuildContext;
  /**
   * `thane dev`: the hot updates of a rebuild, sent to the open pages instead of a reload (null: reload).
   * The output folder is emptied before the first build only, so that the pages' chunks stay.
   */
  hotUpdates?: (() => Promise<HotUpdate[] | null>) | undefined;
  /** Builds the app that is served once more */
  buildAgain?: (() => void) | undefined;
}

export const PostBuildPlugin = (config: PostBuildOptions): Plugin => {
  const { outDir, isProd, serve, buildContext, hotUpdates, buildAgain } = config;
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
  /** The files the last build wrote for the app's build file and for its texts, from the output folder */
  let writtenFiles: SiteFiles = new Map();
  /** Those of them that are the build file's, and what it said when they were named */
  let ownFiles: SiteFiles = new Map();
  let namedFor: BuildFileOutput | null = null;

  /** The app's `src/build.ts`. In an app that is served, a change to what it was made from writes the pages again */
  let disposed = false;
  const buildFile =
    buildContext.buildFile ??
    createBuildFileReader({ entryPoints: config.entryPoints, projectRoot, outDir, watch: serve });
  /** The build that runs, or the last one: its end, and what the build file said when it began (an error, if it failed) */
  let latest: { ended: Promise<void>; end: () => void; said: Promise<unknown> } | undefined;
  buildFile.onChange(async (before) => {
    // A text that the build file reads is the app's too: its change has started a build, which has asked the build file
    const said: unknown = await buildFile.read().catch((error: unknown) => error);
    await latest?.ended;
    if (disposed || (latest && (await latest.said) === said)) return;
    // Its texts are the app's, with their components and their types: they are built, and what is wrong with it is said
    // by that build. In an app that shows none, only its pages and its files are written again
    const shown = await buildContext.content?.read();
    const now = await buildFile.read().catch(() => undefined);
    const hasTexts = [before, now].some((said) => said && Object.keys(said.texts).length > 0);
    if (shown && (hasTexts || shown.failure || !now)) buildAgain?.();
    else rewritePages('The build file runs again');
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
   * the files that one imports, and those of the components in the page's text. A build of one file has none to name,
   * and its page is as it was.
   */
  const withPreloads = (page: string, component: string | null, ofText?: readonly string[]): string =>
    withModulePreloads(page, preloadsOf(builtOutputs, entryOutputs, component, ofText).map(addressOf));

  /** Writes a file of the output that has a folder of its own, and none outside the output folder */
  const writeOutput = async (name: string, content: string | Uint8Array): Promise<void> => {
    const file = path.join(outDir, name);
    if (!isInside(outDir, file)) throw new Error(`${name} is outside the output folder.`);
    refuseLinks(outDir, file);
    await fs.promises.mkdir(path.dirname(path.resolve(file)), { recursive: true });
    await fs.promises.writeFile(file, content);
  };

  /** Writes the files that are not what the last build wrote, removes the ones that are gone, and names what it wrote */
  const writeFiles = async (files: SiteFiles): Promise<string[]> => {
    const changed = [...files].filter(([name, content]) => !isSame(writtenFiles.get(name), content));
    await Promise.all(changed.map(([name, content]) => writeOutput(name, content)));
    for (const name of writtenFiles.keys()) {
      if (!files.has(name)) await fs.promises.rm(path.join(outDir, name), { force: true });
    }
    writtenFiles = files;
    return changed.map(([name]) => name);
  };

  /** The routes with parameters that the last build wrote no page for */
  let withoutPages: string[] = [];

  /**
   * Every page of the routes, with the values that the app's build file gives those with parameters, and with a page for
   * each of its texts
   */
  const pagesOf = async (
    html: string,
    given: BuildFileOutput['pages'],
    content: Content | null,
  ): Promise<{ pages: RoutePage[]; tables: RouteTableHead[] }> => {
    const { tables } = await routeTablesOf(config.entryPoints, projectRoot);
    for (const { file, notes } of tables) {
      for (const note of notes) logger.verbose(`[route-head] ${path.basename(file)}: ${note}`);
    }
    const patterns = tables.flatMap(({ routes }) => routes.map((route) => route.path)).filter(hasParameters);
    const unknown = Object.keys(given).find((pattern) => !patterns.includes(pattern));
    if (unknown !== undefined) {
      const own = patterns.length > 0 ? `The app has ${patterns.join(', ')}.` : 'The app has none.';
      throw new Error(`pages['${unknown}'] is no route with parameters. ${own}`);
    }
    const values = { ...given };
    const heads = new Map<string, Record<string, unknown>>();
    /** Two pages of one route, by the values of its parameters */
    const keyOf = (names: readonly string[], page: Readonly<Record<string, string>>): string =>
      JSON.stringify(names.map((name) => page[name]));
    const taken = new Map<string, Set<string>>();
    for (const article of content?.articles ?? []) {
      const { path: address, pattern } = article;
      heads.set(address, articleHead(recordOf(article)));
      if (!pattern || !hasParameters(pattern)) continue;
      const own = paramsAt(pattern, address);
      const names = Object.keys(own);
      let others = taken.get(pattern);
      if (!others) {
        values[pattern] = [...(values[pattern] ?? [])];
        taken.set(pattern, (others = new Set(values[pattern].map((page) => keyOf(names, page)))));
      }
      const key = keyOf(names, own);
      if (!others.has(key)) values[pattern]!.push(own);
      others.add(key);
    }
    withoutPages = patterns.filter((pattern) => !values[pattern]?.length);
    return { pages: tables.flatMap((table) => routePages(html, table, values, heads)), tables };
  };

  /**
   * The files of the texts for a reader without the app, but for one the app has itself. `shown` is what `--prerender`
   * has read of the pages, which are Markdown then too.
   */
  const filesForReaders = (
    content: Content,
    pages: readonly RoutePage[],
    site: SiteNames,
    shown?: PrerenderResult,
  ): SiteFiles => {
    const texts = new Set(content.articles.map((article) => article.path));
    const others = pages.flatMap((page) => {
      const { address, own, file } = page;
      const tags = shown?.tags.has(file) ? shown.tags.get(file) : page.tags;
      const read = shown?.markdown.get(file);
      const title = page.title ?? read?.title;
      return title && !texts.has(address) && own && tags && listedAddress(tags, own)
        ? [{ address, title, description: descriptionIn(tags), text: read?.text }]
        : [];
    });
    const parts = new Map(
      pages.flatMap(({ address, file }) => {
        const own = shown?.parts.get(file);
        return own ? [[address, own] as const] : [];
      }),
    );
    return new Map([...readerFiles(content, others, site, parts)].filter(([name]) => !isOwnFile(name)));
  };

  /** The pages of the routes, and the files of the app's build file and of its texts */
  const plannedOutput = async (
    html: string,
  ): Promise<{ pages: RoutePage[]; files: SiteFiles; texts: { content: Content; site: SiteNames } | null }> => {
    const own = await buildFile.read();
    const content = (await buildContext.content?.read()) ?? null;
    /** A development build has one page */
    const planned = (pages: RoutePage[], tables: RouteTableHead[]): Awaited<ReturnType<typeof plannedOutput>> => {
      const written = isProd ? pages : [];
      if (!content) return { pages: written, files: ownFiles, texts: null };
      const site = siteNames(tables, html);
      const files = [...dataFiles(content, buildContext.selectorMap), ...filesForReaders(content, pages, site)];
      return { pages: written, files: new Map([...files, ...ownFiles]), texts: { content, site } };
    };
    if (!own) {
      ownFiles = new Map();
      if (!isProd && !content) return planned([], []);
      const { pages, tables } = await pagesOf(isProd ? html : '', {}, content);
      return planned(pages, tables);
    }
    try {
      const [text] = Object.keys(own.texts);
      if (text !== undefined && !content) {
        throw new Error(
          `texts['${text}'] is shown by no page: give one \`loadArticle\` of 'thane/content' as its load.`,
        );
      }
      // Read in a development build too, which writes no page: what is wrong is said at once
      const { pages, tables } = await pagesOf(isProd ? html : '', own.pages, content);
      if (own === namedFor && !content) return planned(pages, tables);
      const taken: [string, string][] = [
        ...Object.keys(builtOutputs).map((output): [string, string] => [path.basename(output), 'a script of the app']),
        ...pages.map(({ file, address }): [string, string] => [file, `the page ${address}`]),
        ...[...(content ? dataFiles(content, undefined).keys() : [])].map((file): [string, string] => [file, 'a text']),
      ];
      if (!pages.some(({ file }) => file === 'index.html')) taken.push(['index.html', 'the page of the app']);
      const { publicInputDir, assetsInputDir, assetsOutputDir } = config;
      ownFiles = namedFiles(own.files, taken, outDir, [
        [publicInputDir, outDir],
        [assetsInputDir, assetsOutputDir],
      ]);
      namedFor = own;
      return planned(pages, tables);
    } catch (error) {
      throw new Error(`${own.name}: ${(error as Error).message}`);
    }
  };

  /**
   * Write the output's pages. A production build writes every static route's own page beside the root index.html
   * (`about/index.html`), and those of the routes with parameters that the app's build file has values for, with the
   * route's head in it, for crawlers and link-preview bots that do not run JavaScript; the root index.html gets the
   * head of `/`. Each page of a production build names its scripts (withPreloads): the root index.html those of `/`, as
   * it is that route's page, and the entry's alone in an app without one. The files of the build file and of the texts
   * come first: with `--prerender` each page is then written again with the content the app shows on it, which it may
   * load from them.
   */
  const writePages = async (): Promise<void> => {
    const html = await renderIndexHtml();
    let root = isProd ? withPreloads(html, null) : html;
    const { pages, files, texts } = await plannedOutput(html);
    const content = texts?.content;
    const changed = await writeFiles(files);
    const ownCount = changed.filter((name) => ownFiles.has(name)).length;
    if (ownCount > 0) logger.info(NAME, `Wrote ${ownCount} file(s) of the build file`);
    if (content && changed.length > ownCount) {
      logger.info(NAME, `Wrote ${content.articles.length} text(s) of the content folder, as Markdown too`);
    }
    if (isProd && texts?.site.origin === '') {
      logger.info(NAME, "No sitemap.xml, feed.xml or robots.txt: they need the `siteUrl` of the route table's meta");
    }
    const articles = new Map(content?.articles.map((article) => [article.path, article]));
    const readerLinks = (page: string, address: string): string =>
      withReaderLinks(page, {
        article: articles.get(address),
        base: config.base,
        hasLlms: content !== undefined && (files.has(LLMS) || isOwnFile(LLMS)),
        hasFeed: files.has(FEED) && !ownFiles.has(FEED),
        prerendered: !!buildContext.prerender,
      });
    if (isProd) root = readerLinks(root, '');

    const routes: PrerenderPage[] = [];
    for (const { file, address, pattern, html: page, tags, component } of pages) {
      const article = articles.get(address);
      const ofText = article?.scan.components.map(({ name }) => content!.components.get(name)!.filePath);
      const pageHtml = readerLinks(withPreloads(page, component, ofText), address);
      const route = address === pattern ? '/' + file.replace(/\/?index\.html$/, '') : address;
      // A text has its Markdown from the build, but for what its components show
      const markdownFrom = texts?.site.origin && !article ? texts.site.origin : undefined;
      const partsFrom = ofText?.length && !article!.hidden ? texts!.site.origin : undefined;
      routes.push({ route, file, tags, markdownFrom, partsFrom });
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
    const changes = new Map(
      [...articles].map(([address, { fields }]) => [
        address,
        (fields['updated'] ?? fields['date']) as string | undefined,
      ]),
    );
    if (!buildContext.prerender) return writeSitemap(pages, changes);

    const { base } = config;
    const ownFallback = isOwnFile(FALLBACK_PAGE);
    const shown = await prerender({ distDir: outDir, base, pages: writtenPages, ownFallback });
    const { written, notes, tags } = shown;
    if (texts) await writeFiles(new Map([...files, ...filesForReaders(texts.content, pages, texts.site, shown)]));
    for (const note of notes) logger.warn(NAME, `Prerender: ${note}`);
    logger.info(NAME, `Prerendered ${written.length} of ${writtenPages.length} page(s)`);
    await writeSitemap(pages, changes, tags);
  };

  /** Whether the app has a file of its own for a name that the build would write: in its public folder, or its build file's */
  const isOwnFile = (name: string): boolean =>
    ownFiles.has(name) || (!!config.publicInputDir && fs.existsSync(path.join(config.publicInputDir, name)));

  /**
   * Lists the pages that search engines are to find, for an app whose route table has a `siteUrl`, and names the list
   * in `robots.txt`. `changes` has the day a page was changed, by its address. `tags` holds the heads as the pages have
   * them with the app on them, null for a page that shows another one; without it, a page's head is what the route table
   * says.
   */
  const writeSitemap = async (
    pages: readonly RoutePage[],
    changes: ReadonlyMap<string, string | undefined>,
    tags: ReadonlyMap<string, readonly HeadTag[] | null> = new Map(),
  ): Promise<void> => {
    if (!pages.some((page) => page.own) || isOwnFile(SITEMAP)) return;
    const addresses = new Map<string, string | undefined>();
    for (const page of pages) {
      const head = tags.has(page.file) ? tags.get(page.file) : page.tags;
      const address = page.own && head && listedAddress(head, page.own);
      if (address) addresses.set(address, changes.get(page.address));
    }
    if (addresses.size === 0) return;
    await writeOutput(SITEMAP, sitemapOf(addresses));
    if (!isOwnFile(ROBOTS)) await writeOutput(ROBOTS, robotsOf(new URL(pages.find((page) => page.own)!.own!).origin));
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

  const descriptionIn = (tags: readonly HeadTag[]): string | undefined =>
    tags.flatMap((tag) => ('meta' in tag && tag.meta['name'] === 'description' ? [tag.meta['content']!] : []))[0];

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
        const { promise: ended, resolve: end } = Promise.withResolvers<void>();
        latest = { ended, end, said: buildFile.read().catch((error: unknown) => error) };
        // A folder that is served is emptied once: it holds the last build that succeeded until the next one has.
        // The bundler takes away the scripts that a later build does not write, and writePages the pages
        if (!serve || !emptiedOnce) await prepareOutDir();
        emptiedOnce = true;
        // Resolved: on Windows, Bun fails to make a folder that is there already when its path starts with `..`
        await fs.promises.mkdir(path.resolve(outDir), { recursive: true });
      });

      const onEnd = async (metafile: Metafile | undefined): Promise<void> => {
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
      };
      build.onEnd(({ metafile }) => onEnd(metafile).finally(latest?.end));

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
