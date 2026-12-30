/**
 * `thane/build`: what an app's build file imports. The build file is `build.ts` beside the entry (`src/build.ts`),
 * and says what a build writes that no route table and no folder holds: the pages of the routes with parameters, texts
 * that come from somewhere else, and files whose content is worked out. It runs in Bun on the machine that builds
 * (run.ts), and nothing of it is in the app.
 *
 * The types of Bun and Node are not needed to write one: `filesIn()` reads files, `fetch` asks a server, and what
 * takes time is awaited at the top of the file.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ExtractRouteParams, RoutePatternWithParams } from '../../runtime/router.js';
import { currentRun, sourcesIn } from './shared.js';

/** The app's patterns with parameters; any string while its route types are not generated */
type PatternWithParams = string extends RoutePatternWithParams
  ? string
  : Extract<RoutePatternWithParams, `${string}:${string}` | `${string}/*`>;

/** A value for each parameter of a pattern: `{ slug: 'first-steps' }` for `/docs/:slug` */
type PageValues<P extends string> = string extends P
  ? { readonly [name: string]: string | number }
  : { readonly [K in ExtractRouteParams<P>]: string | number };

export interface BuildFile {
  /** For a route with parameters, the values of each page a build writes: `{ '/docs/:slug': [{ slug: 'start' }] }` */
  readonly pages?: { readonly [P in PatternWithParams]?: readonly PageValues<P>[] };
  /** Files by their address in the site, each its text or its bytes: `{ '/feed.xml': feed }` */
  readonly files?: { readonly [address: `/${string}`]: string | Uint8Array };
  /**
   * Texts of the app by their place in its `content/` folder, each as Markdown with its front matter:
   * `{ 'releases/2.0.md': text }` is `/releases/2.0`. A build uses one as if its file were there, and in the place of a
   * file that is.
   */
  readonly texts?: { readonly [file: `${string}.md`]: string };
}

/** What a build writes besides the app: the default export of `src/build.ts` */
export const defineBuild = (build: BuildFile): BuildFile => build;

/** A file that `filesIn()` found */
export interface TextFile {
  /** From the project's folder, with forward slashes: `content/docs/start.md` */
  readonly path: string;
  readonly text: string;
}

/**
 * The files of the project that match a pattern, in the order of their paths, each with its text:
 * `filesIn('content/docs/*.md')`. `thane dev` runs the build file again when one of them changes, and when one is
 * added or removed.
 *
 * @throws when no file matches: a pattern with a mistake in it would build a site without its pages
 */
export const filesIn = (pattern: string): TextFile[] => {
  // As the files are named, for a watch to compare the two
  pattern = pattern.replace(/^(\.\/)+/, '');
  const run = currentRun();
  const found = sourcesIn('.', pattern, run?.output ?? '');
  run?.patterns.set(pattern, found);
  if (found.length === 0) throw new Error(`filesIn('${pattern}') found no file in ${resolve('.')}.`);
  return found.map((path) => ({ path, text: readFileSync(path, 'utf8') }));
};
