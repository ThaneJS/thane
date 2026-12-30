/**
 * 'thane/content': the app's texts, written in Markdown in its `content/` folder. A build turns each one into HTML and
 * writes it into a file, which is loaded with the page that shows it: no text is in the app's script.
 */
import type { Cleanups } from './signal.js';
import type { Fragment } from './markers.js';
import type { RoutePaths } from './router.js';
import type { CompiledFragment } from './fragment.js';
import { __T, registerGlobalStyles, type ComponentRef } from './component.js';
import { articleHead, type ArticleRecord } from './article-head.js';
import { components } from './content-components.js';

/** The address of the folder with the texts' files, which a build of an app that imports this module defines */
declare const __THANE_CONTENT__: string | undefined;

/**
 * The hidden files that a build generates in `.thane/types` add the fields that the app's texts have: those of every
 * text a route shows, and those of every text in a folder.
 */
declare global {
  namespace ThaneTypeRegistry {
    interface ContentRoutes {}
    interface ContentFolders {}
  }
}

/** The fields that Thane knows in a front matter. Each is optional, but in a folder whose texts all have it */
interface KnownFields {
  /** One or two sentences: for search engines, link previews, `llms.txt` and the feed */
  description?: string | undefined;
  /** The day it was published, `2026-12-30`: a text that has one is in `/feed.xml`, and newer ones are listed first */
  date?: string | undefined;
  /** The day it was last changed */
  updated?: string | undefined;
  author?: string | undefined;
  /** The image of its link previews, as an address */
  image?: string | undefined;
  /** Its place in a list, before those without one */
  order?: number | undefined;
  /** Shown by `thane dev`, and left out of a production build */
  draft?: boolean | undefined;
  robots?: string | undefined;
  canonical?: string | undefined;
}

/** The known fields, with those the texts have in their place */
type WithFields<Fields> = {
  readonly [K in keyof (Omit<KnownFields, keyof Fields> & Fields)]: (Omit<KnownFields, keyof Fields> & Fields)[K];
};
type FieldsOf<Registry, Key extends string> = WithFields<Key extends keyof Registry ? Registry[Key] : {}>;

interface Titled {
  readonly title: string;
  /** Its address in the app: `/docs/first-steps` */
  readonly path: RoutePaths;
  /** The address of the same text as Markdown, `/docs/first-steps.md`. A page that not everyone may see has none */
  readonly markdown?: string | undefined;
}

/** A folder of the app's texts, as an address: `/docs`, and `/` for all of them */
export type ContentFolder = [keyof ThaneTypeRegistry.ContentFolders] extends [never]
  ? string
  : keyof ThaneTypeRegistry.ContentFolders & string;

/** What a list says of an article: its title, its address and the fields of its front matter */
export type ArticleInfo<Folder extends string = string> = Titled & FieldsOf<ThaneTypeRegistry.ContentFolders, Folder>;

declare const articleBody: unique symbol;

/** The text of an article, which a template shows: `${data.body}` */
export interface ArticleBody extends Fragment {
  readonly [articleBody]: true;
}

/** A heading of an article, for a list of its contents: `<a href=${`#${heading.id}`}>${heading.text}</a>` */
export interface ArticleHeading {
  readonly id: string;
  readonly text: string;
  /** 2 for `##`, 3 for `###` */
  readonly level: number;
}

/** An article: what `loadArticle` gives a page */
export type Article<Pattern extends string = string> = Titled &
  FieldsOf<ThaneTypeRegistry.ContentRoutes, Pattern> & {
    readonly body: ArticleBody;
    readonly headings: readonly ArticleHeading[];
  };

/** A body as the build writes it: HTML, and the components in it with their props and what is between their tags */
interface Body {
  html: string;
  parts?: [component: string, props: Record<string, unknown>, children?: Body][];
}

/** What a page needs for code and notes to look like code and notes. Any style of the app's own wins over it */
const STYLES =
  ':where(.code-c){color:light-dark(#59636e,#9198a1)}:where(.code-s){color:light-dark(#0a3069,#a5d6ff)}' +
  ':where(.code-n,.code-a){color:light-dark(#0550ae,#79c0ff)}:where(.code-k,.code-d){color:light-dark(#cf222e,#ff7b72)}' +
  ':where(.code-f){color:light-dark(#8250df,#d2a8ff)}:where(.code-t){color:light-dark(#953800,#ffa657)}' +
  ':where(.code-g,.code-i){color:light-dark(#116329,#7ee787)}:where(pre:has(>code)){overflow-x:auto}' +
  ':where(pre mark){display:inline-block;min-width:100%;color:inherit;background:light-dark(#fff8c5,#bb800926)}' +
  ':where(.callout){--c:light-dark(#0969da,#4493f8);margin:1em 0;padding:.1em 1em;border-inline-start:.25em solid var(--c)}' +
  ':where(.callout-title){color:var(--c);font-weight:600}:where(.callout-tip){--c:light-dark(#1a7f37,#3fb950)}' +
  ':where(.callout-important){--c:light-dark(#8250df,#ab7df8)}:where(.callout-warning){--c:light-dark(#9a6700,#d29922)}' +
  ':where(.callout-caution){--c:light-dark(#d1242f,#f85149)}';

const files = new Map<string, Promise<unknown>>();

/** A file of the build, by the address it is about; null when there is none. It is asked for once */
const read = <T>(kind: 'pages' | 'lists', path: string): Promise<T | null> => {
  const folder = typeof __THANE_CONTENT__ === 'undefined' ? '/content/' : __THANE_CONTENT__;
  const file = `${folder}${kind}${path.replace(/\/$/, '') || '/index'}.json`;
  let reading = files.get(file);
  if (!reading) {
    reading = fetch(file).then((response) => {
      // A host may answer with the app's page for a file that is not there
      if (response.status === 404 || response.headers.get('content-type')?.includes('html')) return null;
      if (!response.ok) throw new Error(`${file} was answered with ${response.status}.`);
      return response.json();
    });
    files.set(file, reading);
    // The next one asks again
    reading.catch(() => files.delete(file));
  }
  return reading as Promise<T | null>;
};

const namesIn = ({ parts = [] }: Body): string[] =>
  parts.flatMap(([name, , children]) => (children ? [name, ...namesIn(children)] : [name]));

/** A body as a fragment that a template mounts, with its components in their elements */
const fragmentOf = ({ html, parts }: Body, loaded: ReadonlyMap<string, ComponentRef>): Fragment => {
  const fragment: CompiledFragment = { t: __T(html) };
  if (parts) {
    fragment.b = ({ root, place }, _elements, cleanups: Cleanups) => {
      const hosts = [...root.querySelectorAll<HTMLElement>('[data-part]')];
      place();
      parts.forEach(([name, props, children], i) => {
        const host = hosts[i]!;
        host.removeAttribute('data-part');
        cleanups.push(
          loaded.get(name)!.__f(host, children ? { ...props, children: fragmentOf(children, loaded) } : props),
        );
      });
    };
  }
  return fragment as unknown as Fragment;
};

/**
 * Loads the article at a page's address, as the page's load: its title, its text as a template's content, its headings,
 * and every field of its front matter. The page's head is the article's from then on. An address that no text has shows
 * the `notFound` route.
 *
 * @example
 * // content/docs/first-steps.md is /docs/first-steps
 * export const DocPage = definePage('/docs/:slug', loadArticle, ({ data }) => html`
 *   <h1>${data.title}</h1>
 *   ${data.body}
 * `);
 */
export const loadArticle = async <Pattern extends string>(route: {
  readonly pattern: Pattern;
  readonly path: string;
}): Promise<Article<Pattern> | null> => {
  const article = await read<ArticleRecord & { body: Body }>('pages', route.path);
  if (!article) return null;
  const { body, headings, ...fields } = article;
  // With the page, and not after it: nothing moves once the text is there
  const loaded = new Map<string, ComponentRef>();
  await Promise.all([...new Set(namesIn(body))].map(async (name) => loaded.set(name, await components[name]!())));
  registerGlobalStyles(STYLES);
  (route as { __h?: unknown }).__h = articleHead(fields as ArticleRecord);
  return { ...fields, headings, body: fragmentOf(body, loaded) } as unknown as Article<Pattern>;
};

/**
 * The articles in a folder and the folders below it, without their texts: for a menu, or the list of a blog. They are
 * in their `order`, then the newest first, then by address. The text of the folder itself, `docs/index.md`, is not
 * among them.
 *
 * @example
 * export const BlogPage = definePage('/blog', () => listArticles('/blog'), ({ data }) => html`
 *   <ul>${repeat(data, (post) => html`<li><a href=${post.path}>${post.title}</a></li>`)}</ul>
 * `);
 */
export const listArticles = async <const Folder extends ContentFolder>(
  folder: Folder,
): Promise<ArticleInfo<Folder>[]> => (await read<ArticleInfo<Folder>[]>('lists', folder)) ?? [];
