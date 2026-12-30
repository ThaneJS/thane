/**
 * The texts of an app, read and checked for one build: each article with its route, its body as the page shows it, and
 * what its links, images and components lead to. An app that does not import `thane/content` has none.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import type { ComponentDefinition, Diagnostic } from '../types.js';
import { ErrorCode, createDiagnostic, snippet } from '../errors.js';
import { canonicalName } from '../typescript.js';
import { closestName } from '../utils/closest-name.js';
import { createBuildContext, isInside, sourceCache } from '../utils/index.js';
import { patternOf } from '../utils/route-patterns.js';
import { findComponentDeclarations } from '../utils/ast-utils.js';
import { collectModuleGraph, createModuleResolver, importedSpecifiers } from '../utils/module-graph.js';
import { readRouteTableHeads, type RouteTableHead } from '../plugins/router-typegen/route-head.js';
import { BuildFileError } from '../build-file/build-file.js';
import { CONTENT_ENTRY, CONTENT_FOLDER, contentFiles, inOrder, readArticles, type Article } from './articles.js';
import type { TextProblem } from './front-matter.js';
import { sizeOf } from './images.js';
import {
  addressEdit,
  calloutProblems,
  componentEditsFor,
  markdownOf,
  render,
  type Rendered,
  type Size,
} from './render.js';
import type { Scan, WrittenAddress } from './scan.js';

/** Where a link of a text leads */
type Target =
  | { to: 'article'; article: ContentArticle; hash: string }
  /** A page or a file of the site, by its address */
  | { to: 'site'; address: string }
  | { to: 'elsewhere' };

export interface ContentArticle extends Article {
  /** The pattern of the route that shows it */
  pattern: string | undefined;
  /** Not every visitor may see its page, or it asks not to be found: no list for a crawler names it */
  hidden: boolean;
  targets: Map<WrittenAddress, Target>;
  rendered: Rendered;
}

export interface Content {
  /** The content folder, and every file in it, by its name there */
  folder: string;
  files: string[];
  /** In the order of a list */
  articles: ContentArticle[];
  problems: Diagnostic[];
  /** Why the texts of the app's build file are missing here */
  failure?: BuildFileError;
  /** The components that the texts use, by the name they use */
  components: Map<string, ComponentDefinition>;
  /** The files that the texts show or link to, by their address in the output */
  assets: Map<string, Uint8Array>;
}

export interface ContentOptions {
  projectRoot: string;
  entryPoints: string[];
  /** A production build leaves the drafts out */
  isProd: boolean;
  /** Before the address of each file of the build (`--base`) */
  base: string;
  /** The texts that the app's build file gives, by their names in the content folder */
  made: () => Promise<Readonly<Record<string, string>>>;
  /** The addresses of the files that it gives; null when nothing may be run to find out */
  given: () => Promise<ReadonlySet<string> | null>;
  /** The folders that are copied into the output, each with the address it is copied to */
  copied: { folder: string; address: string }[];
}

/** Where the files of the texts are in the output, after the base */
export const DATA_FOLDER = 'content';

/** What a text says is wrong, as the build reports it */
export const problemAt = ({ file, text }: Article, code: ErrorCode, { message, fix, at }: TextProblem): Diagnostic => {
  const before = text.slice(0, at);
  const line = lineInFile(file, text, before.split('\n').length);
  return createDiagnostic('error', code, message, fix, { file, line, column: at - before.lastIndexOf('\n') });
};

/** The line of a file that a line of its text is, where the app's build file has made the text from that file */
const lineInFile = (file: string, text: string, line: number): number => {
  if (!existsSync(file)) return line;
  const written = readFileSync(file, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/);
  const shown = text.split('\n')[line - 1]!;
  if (written[line - 1] === shown) return line;
  const same = written.flatMap((one, i) => (one === shown ? [i + 1] : []));
  return same.sort((a, b) => Math.abs(a - line) - Math.abs(b - line))[0] ?? line;
};

/** An address without its query and its hash, and what stands after the `#` */
const partsOf = (address: string): { path: string; query: string; hash: string } => {
  const [, path, query = '', hash = ''] = /^([^?#]*)(\?[^#]*)?(?:#(.*))?$/s.exec(address)!;
  return { path: path!, query, hash };
};

const readable = (address: string): string => {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
};

/** A file as a message names it, by its place in the content folder or in the project */
const named = (folder: string, file: string): string => {
  const name = relative(folder, file).replaceAll('\\', '/');
  return snippet(
    basename(folder) === CONTENT_FOLDER && !name.startsWith('..') ? `${CONTENT_FOLDER}/${name}` : name,
    48,
  );
};

const isFile = (file: string): boolean => statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;

/** The route tables of the app, and whether it imports `thane/content` */
const readApp = async (
  entryPoints: string[],
  projectRoot: string,
): Promise<{ usesContent: boolean; tables: RouteTableHead[]; appFiles: ReadonlySet<string> }> => {
  const resolver = createModuleResolver(projectRoot);
  const files = await collectModuleGraph(entryPoints, resolver);
  const sources = await Promise.all(files.map((file) => sourceCache.get(file)));
  const usesContent = sources.some(
    (one) => one?.source.includes(CONTENT_ENTRY) && importedSpecifiers(one.sourceFile).includes(CONTENT_ENTRY),
  );
  const tables = usesContent ? await Promise.all(files.map((file) => readRouteTableHeads(file, resolver))) : [];
  return { usesContent, tables: tables.flat(), appFiles: new Set(files.map((file) => canonicalName(resolve(file)))) };
};

/** The body of each text, with what it was made from besides the text: its links, its title and the sizes of the images */
const bodies = new WeakMap<Scan, { from: string; rendered: Rendered }>();

const readContent = async (options: ContentOptions): Promise<Content | null> => {
  const { projectRoot, entryPoints, isProd, base, copied, made, given } = options;
  const { usesContent, tables, appFiles } = await readApp(entryPoints, projectRoot);
  if (!usesContent) return null;

  const folder = join(resolve(projectRoot), CONTENT_FOLDER);
  let failure: BuildFileError | undefined;
  /** What the build file says, or `otherwise` when it did not: the build reports why once */
  const said = async <T>(asked: Promise<T>, otherwise: T): Promise<T> => {
    try {
      return await asked;
    } catch (error) {
      if (!(error instanceof BuildFileError)) throw error;
      failure = error;
      return otherwise;
    }
  };
  const texts = await said(made(), {});
  const [files, all] = await Promise.all([contentFiles(folder), readArticles(folder, texts)]);
  const problems: Diagnostic[] = [];
  /** A draft that the build leaves out may be as unfinished as it is */
  const isLeftOut = ({ fields }: Article): boolean => isProd && fields['draft'] === true;
  const report = (article: Article, code: ErrorCode, problem: TextProblem): void => {
    // Where a link goes and what shows a text is not known without all of the texts
    const isKnown = !failure || (code !== ErrorCode.CONTENT_LINK && code !== ErrorCode.CONTENT_ADDRESS);
    if (isKnown && !isLeftOut(article)) problems.push(problemAt(article, code, problem));
  };

  // ── Routes ──
  const routes = tables.flatMap((table) => table.routes);
  const patterns = routes.map(({ path }) => path);
  const isComplete = tables.every((table) => table.complete);
  const byPath = new Map<string, ContentArticle>();
  const byFile = new Map<string, ContentArticle>();
  for (const one of all) {
    const pattern = patternOf(one.path, patterns);
    const route = routes.find(({ path }) => path === pattern);
    const hidden = route?.open === false || /\b(noindex|none)\b/i.test(String(one.fields['robots'] ?? ''));
    const article: ContentArticle = { ...one, pattern, hidden, targets: new Map(), rendered: undefined as never };
    byFile.set(article.file, article);
    for (const problem of one.problems.fields) report(one, ErrorCode.CONTENT_FIELDS, problem);
    for (const problem of one.problems.markup) report(one, ErrorCode.CONTENT_MARKUP, problem);
    for (const problem of calloutProblems(one.scan)) report(one, ErrorCode.CONTENT_MARKUP, problem);
    const other = byPath.get(one.path.toLowerCase());
    if (other) {
      report(one, ErrorCode.CONTENT_ADDRESS, {
        message: `This text has the address \`${snippet(one.path, 60)}\`, and so has ${named(folder, other.file)}.`,
        fix: 'Rename one of them: the address of a text is its place in the content folder.',
        at: 0,
      });
    } else byPath.set(one.path.toLowerCase(), article);
    if (!pattern && isComplete) report(one, ErrorCode.CONTENT_ADDRESS, noRoute(one.path));
  }

  // ── Links and images ──
  const assets = new Map<string, Uint8Array>();
  const sizes = new Map<string, Size>();
  const addressPrefix = `${base.replace(/\/$/, '')}/${DATA_FOLDER}/files/`;
  /** The address of a file beside the texts, which the build copies under a name of its content */
  const assetOf = async (file: string): Promise<string> => {
    const bytes = await readFile(file);
    const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 8);
    const extension = extname(file);
    const name = `${basename(file, extension).replace(/[^\w.-]+/g, '-')}-${hash}${extension.toLowerCase()}`;
    assets.set(`${DATA_FOLDER}/files/${name}`, bytes);
    const size = await sizeOf(file);
    if (size) sizes.set(addressPrefix + name, size);
    return addressPrefix + name;
  };
  /** The file that the build copies to an address, when there is one */
  const copiedFile = (address: string): string | undefined =>
    copied
      .filter((from) => address.startsWith(from.address))
      .map((from) => join(from.folder, readable(address.slice(from.address.length))))
      .find(isFile);
  /** What the build writes for a crawler or an agent (site-files.ts, sitemap.ts) */
  const hasSite = tables.some(({ site }) => site['siteUrl'] !== undefined);
  const own = new Set([
    '/llms.txt',
    '/llms-full.txt',
    ...(hasSite ? ['/sitemap.xml', '/robots.txt', '/feed.xml'] : []),
  ]);
  /** Whether an address that no text has is a file of the site, or a folder with a page of its own */
  const isOfSite = async (path: string): Promise<boolean> => {
    const names = [path, `${path.replace(/\/$/, '')}/index.html`];
    if (own.has(path) || names.some(copiedFile)) return true;
    const copy = path.endsWith('.md') && byPath.get(path === '/index.md' ? '/' : path.slice(0, -3).toLowerCase());
    if (copy && !copy.hidden) return true;
    // The build file is run for its files only when a link asks for one
    const files = await said(given(), null);
    return files === null || names.some((name) => files.has(name));
  };

  const follow = async (article: ContentArticle, link: WrittenAddress): Promise<Target | TextProblem> => {
    const { address, image, start: at } = link;
    const { path, query, hash } = partsOf(address);
    const shown = snippet(address, 60);
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(address)) return { to: 'elsewhere' };
    if (path === '') return address === '' ? noAddress(at) : { to: 'article', article, hash };
    if (path.startsWith('/')) {
      const to = byPath.get(path.replace(/(.)\/$/, '$1').toLowerCase());
      if (to && !image)
        return to.path === path.replace(/(.)\/$/, '$1') ? leadsTo(article, to, hash, at) : otherCase(to, at);
      const file = copiedFile(path);
      if (file) {
        const size = image ? await sizeOf(file) : undefined;
        if (size) sizes.set(path, size);
        return { to: 'site', address };
      }
      const pattern = patternOf(path.replace(/(.)\/$/, '$1'), patterns);
      const isArticles = pattern !== undefined && [...byPath.values()].some((one) => one.pattern === pattern);
      if (!image && ((pattern && !isArticles) || !isComplete)) return { to: 'site', address };
      if (await isOfSite(path)) return { to: 'site', address };
      if (image || /\.[a-z\d]+$/i.test(path)) {
        return {
          message: `\`${shown}\` is no file of the site.`,
          fix: 'Put the file beside the text and name it from there, `./chart.png`, or put it into the public folder.',
          at,
        };
      }
      const near = closestName(
        path,
        [...byPath.values()].map((one) => one.path),
      );
      return {
        message: `The link to \`${shown}\` goes nowhere: ${isArticles ? 'no text has that address' : 'no text and no route has that address'}.`,
        fix: near
          ? `Write \`${snippet(near, 60)}\`, which is the nearest one there is.`
          : 'Correct the address, or name the file of the text: `[First steps](./first-steps.md)`.',
        at,
      };
    }
    const file = resolve(dirname(article.file), readable(path));
    const to = byFile.get(file);
    if (to && !image) return leadsTo(article, to, hash, at);
    if (isInside(folder, file) && isFile(file) && !path.endsWith('.md')) {
      return { to: 'site', address: (await assetOf(file)) + query + (hash && `#${hash}`) };
    }
    if (isFile(`${file}.md`) && !image) {
      return {
        message: `The link to \`${shown}\` names a text without the ending of its file.`,
        fix: `Write \`${snippet(path, 50)}.md\`: the build makes the address of it.`,
        at,
      };
    }
    return {
      message: `${image ? 'The image' : 'The link to'} \`${shown}\` is no file: ${named(folder, file)} is not there${isInside(folder, file) ? '' : ', nor in the content folder'}.`,
      fix: image
        ? 'Name the image from the folder of this text, `./chart.png`, or from the public folder, `/images/chart.png`.'
        : 'Name the file of the text you mean, from the folder of this one: `[First steps](./first-steps.md)`.',
      at,
    };
  };
  const leadsTo = (from: ContentArticle, to: ContentArticle, hash: string, at: number): Target | TextProblem =>
    to.fields['draft'] === true && from.fields['draft'] !== true
      ? {
          message: `The link goes to ${named(folder, to.file)}, which is a draft: a production build leaves it out.`,
          fix: 'Take the link away until that text is done, or take `draft: true` out of its front matter.',
          at,
        }
      : { to: 'article', article: to, hash };

  const built = [...byFile.values()].filter((article) => !isLeftOut(article));
  await Promise.all(
    built.map(async (article) => {
      for (const link of article.scan.addresses) {
        const target = await follow(article, link);
        if ('to' in target) article.targets.set(link, target);
        else report(article, ErrorCode.CONTENT_LINK, target);
      }
      // The image of its previews is one of its files too
      const { image } = article.fields;
      if (typeof image === 'string') {
        const at = Math.max(0, article.text.indexOf(image));
        const target = await follow(article, { address: image, image: true, start: at, end: at + image.length });
        if (!('to' in target)) report(article, ErrorCode.CONTENT_LINK, target);
        else if (target.to === 'site') article.fields = { ...article.fields, image: target.address };
      }
    }),
  );

  // ── Components ──
  const used = new Set(built.flatMap(({ scan }) => scan.components.map(({ name }) => name)));
  const components = new Map<string, ComponentDefinition>();
  if (used.size > 0) {
    const found = await componentsNamed(used, projectRoot, appFiles);
    for (const article of built) {
      for (const { name, start: at } of article.scan.components) {
        const { component, problem } = found.get(name)!;
        if (component) components.set(name, component);
        else report(article, ErrorCode.CONTENT_COMPONENT, { ...problem!, at });
      }
    }
  }

  // ── The bodies, and then the ids that links name in them ──
  const allSizes = JSON.stringify([...sizes]);
  for (const article of built) {
    const { text, from, scan, heading, targets } = article;
    const edits = [...targets].flatMap(([link, target]) =>
      target.to === 'elsewhere' ? [] : [addressEdit(link, addressIn(target, article))],
    );
    if (heading) edits.push(heading);
    // A rebuild reads each text as it was found before (articles.ts), and with it its scan
    const madeFrom = JSON.stringify(edits) + allSizes;
    let made = bodies.get(scan);
    if (made?.from !== madeFrom) {
      made = { from: madeFrom, rendered: render(text, from, scan, { edits, sizes }) };
      bodies.set(scan, made);
    }
    article.rendered = made.rendered;
  }
  for (const article of built) {
    for (const [link, target] of article.targets) {
      if (target.to !== 'article' || !target.hash || target.hash === 'top') continue;
      const { ids } = target.article.rendered;
      const id = readable(target.hash);
      if (ids.has(id)) continue;
      const near = closestName(id, [...ids]);
      const where = target.article === article ? 'this text' : named(folder, target.article.file);
      report(article, ErrorCode.CONTENT_LINK, {
        message: `The link to \`#${snippet(id, 50)}\` finds no heading with that id in ${where}.`,
        fix: near
          ? `Write \`#${snippet(near, 60)}\`, which is the nearest one there is.`
          : 'Correct it, or give the heading that id: `## Install {#install}`.',
        at: link.start,
      });
    }
  }

  const articles = [...byPath.values()].filter((article) => !isLeftOut(article)).sort(inOrder);
  return { folder, files, articles, problems, components, assets, ...(failure && { failure }) };
};

const noAddress = (at: number): TextProblem => ({
  message: 'This link names no address.',
  fix: 'Name the file of another text, `./first-steps.md`, a heading of this one, `#install`, or an address.',
  at,
});

const otherCase = (to: Article, at: number): TextProblem => ({
  message: `The link goes to \`${snippet(to.path, 60)}\`, and writes it in other capitals: a host finds no page there.`,
  fix: `Write \`${snippet(to.path, 60)}\`.`,
  at,
});

const noRoute = (path: string): TextProblem => {
  const [, folder, below] = /^(\/[^/]*)(\/)?/.exec(path)!;
  const pattern = below ? `${folder}/*` : path;
  return {
    message: `No route of the app has the address \`${snippet(path, 60)}\`, so nothing shows this text.`,
    fix: `Add the route \`'${snippet(pattern, 32)}'\` with a page that loads it: \`definePage('${snippet(pattern, 32)}', loadArticle, …)\`.`,
    at: 0,
  };
};

/** Where a link of `from` leads, as the page writes it */
const addressIn = (target: Exclude<Target, { to: 'elsewhere' }>, from: Article): string => {
  if (target.to === 'site') return target.address;
  const hash = target.hash && `#${target.hash}`;
  return target.article.path === from.path && hash ? hash : target.article.path + hash;
};

/** A component, or what is wrong with the name a text gives it */
interface Named {
  component?: ComponentDefinition;
  problem?: Omit<TextProblem, 'at'>;
}

/** The component that each name in a text stands for */
const componentsNamed = async (
  names: ReadonlySet<string>,
  projectRoot: string,
  appFiles: ReadonlySet<string>,
): Promise<Map<string, Named>> => {
  const { components: own } = await createBuildContext(projectRoot, projectRoot);
  const pages = new Set<ComponentDefinition>();
  for (const component of own.filter(({ name }) => names.has(name))) {
    const source = await sourceCache.get(component.filePath);
    const declared = source && findComponentDeclarations(source.sourceFile).find(({ name }) => name === component.name);
    if (declared?.page) pages.add(component);
  }
  const usable = own.filter((component) => component.exported && !pages.has(component));
  return new Map(
    [...names].map((name): [string, Named] => {
      const shown = `<${snippet(name, 30)}>`;
      const same = usable.filter((component) => component.name === name);
      // Another app of the same project may have one of that name: the app's own is the one it reaches
      const reached = same.filter(({ filePath }) => appFiles.has(canonicalName(resolve(filePath))));
      const [component, other] = reached.length > 0 ? reached : same;
      if (component && !other) return [name, { component }];
      if (component) {
        const places = `${named(projectRoot, component.filePath)} and ${named(projectRoot, other!.filePath)}`;
        return [
          name,
          {
            problem: {
              message: `\`${shown}\` may be one of two components, in ${places}.`,
              fix: 'Give one of them another name.',
            },
          },
        ];
      }
      const hidden = own.find((one) => one.name === name);
      if (hidden) {
        const why = pages.has(hidden) ? 'is a page, which only the router shows' : 'is not exported';
        const fix = pages.has(hidden)
          ? 'Make a component of what the text shows, with `defineComponent`.'
          : `Write \`export const ${snippet(name, 30)} = …\`.`;
        return [name, { problem: { message: `\`${shown}\` in ${named(projectRoot, hidden.filePath)} ${why}.`, fix } }];
      }
      const near = closestName(
        name,
        usable.map((one) => one.name),
      );
      const fix = near
        ? `Write \`<${snippet(near, 30)}>\`, which is the nearest one there is.`
        : `Export a component of that name, or write code between backticks: \`${shown}\` in a text is a component.`;
      return [name, { problem: { message: `No component of the app is called \`${snippet(name, 30)}\`.`, fix } }];
    }),
  );
};

/**
 * A text as Markdown for a reader without a browser, with its addresses made whole: a link to another text leads to
 * the Markdown of that one. `shown` has what each of its components shows, where a build with `--prerender` has seen it.
 */
export const articleMarkdown = (
  { text, from, scan, targets }: ContentArticle,
  origin: string,
  shown: readonly string[] = [],
): string => {
  const edits = [...targets].flatMap(([link, target]) => {
    if (target.to === 'elsewhere') return [];
    if (target.to === 'site') return target.address[0] === '/' ? [addressEdit(link, origin + target.address)] : [];
    const { article, hash } = target;
    if (link.address.startsWith('#')) return [];
    const path = article.hidden ? article.path : markdownAddress(article.path);
    return [addressEdit(link, origin + path + (hash && `#${hash}`))];
  });
  return markdownOf(text, from, scan, [...componentEditsFor(text, scan, shown), ...edits]);
};

/** The address of the Markdown of a page: `/docs/start.md`, and `/index.md` for `/` */
export const markdownAddress = (path: string): string => (path === '/' ? '/index.md' : `${path}.md`);

export interface ContentSource {
  /** The content of the build that runs, which is read once for it; null for an app that shows none */
  read(): Promise<Content | null>;
  /** The texts that the app's build file gives, for the types of their fields; null when it did not say */
  made(): Promise<Readonly<Record<string, string>> | null>;
  /** The next build reads it again */
  reset(): void;
}

export const createContentSource = (options: ContentOptions): ContentSource => {
  let reading: Promise<Content | null> | undefined;
  return {
    read: () => (reading ??= readContent(options)),
    made: () =>
      options.made().catch((error: unknown) => {
        if (error instanceof BuildFileError) return null;
        throw error;
      }),
    reset: () => void (reading = undefined),
  };
};

/** What the texts of an app reach besides what its entry does: the files of their components */
export const contentEntries = (content: Content | null): string[] => [
  ...new Set([...(content?.components.values() ?? [])].map(({ filePath }) => filePath)),
];
