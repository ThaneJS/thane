/**
 * The files a build writes for the texts of an app. The app loads two kinds of them: each article, and the list of each
 * folder. The others are for whoever reads the site without it, a search engine, a feed reader or an agent: a Markdown
 * copy of each article, `llms.txt` and `llms-full.txt`, and `feed.xml`.
 */
import type { ArticleRecord } from '../../runtime/article-head.js';
import { hostTag } from '../plugins/reactive-binding-compiler/child-hosts.js';
import type { RouteTableHead } from '../plugins/router-typegen/route-head.js';
import { foldersOf } from './articles.js';
import { DATA_FOLDER, articleMarkdown, markdownAddress, type Content, type ContentArticle } from './content.js';
import { withElements } from './render.js';
import { decoded } from './scan.js';

export type SiteFiles = Map<string, string | Uint8Array>;

/** What the site says of itself, for the files that are about all of it */
export interface SiteNames {
  /** `https://example.com`, or nothing for a site without a `siteUrl`: its addresses then start with `/` */
  origin: string;
  name: string;
  description: string | undefined;
}

/** A page of the site that is no article, and may be found */
export interface OtherPage {
  address: string;
  title: string;
  description: string | undefined;
  /** What it shows, as Markdown: known once `--prerender` has opened it */
  text?: string | undefined;
}

/** The name of a file for an address: a host decodes what it is asked for */
const fileFor = (address: string): string => decodeURIComponent(address).slice(1);

/** An article as the app gets it, without its text */
export const recordOf = ({ path, title, fields, hidden }: ContentArticle): ArticleRecord => ({
  path,
  title,
  ...(!hidden && { markdown: markdownAddress(path) }),
  ...fields,
});

/** The file an article is loaded from, from the output folder */
export const articleFile = (path: string): string => `${DATA_FOLDER}/pages/${fileFor(path) || 'index'}.json`;

/** What the app loads: a file for each article, and one for each folder that has articles below it */
export const dataFiles = (
  { articles, assets, components }: Content,
  selectors: ReadonlyMap<string, string> | undefined,
): SiteFiles => {
  // The element a component is mounted in has the name of its selector, which a production build shortens
  const elementOf = (name: string): string => {
    const { selector } = components.get(name)!;
    return hostTag(selectors?.get(selector) ?? selector);
  };
  const files: SiteFiles = new Map(assets);
  const lists = new Map<string, ArticleRecord[]>();
  for (const article of articles) {
    const record = recordOf(article);
    const { body, headings } = article.rendered;
    const shown = withElements(body, elementOf);
    files.set(articleFile(article.path), JSON.stringify({ ...record, headings, body: shown }));
    for (const folder of foldersOf(article.path)) {
      if (!lists.has(folder)) lists.set(folder, []);
      lists.get(folder)!.push(record);
    }
  }
  for (const [folder, list] of lists) {
    files.set(`${DATA_FOLDER}/lists/${fileFor(folder) || 'index'}.json`, JSON.stringify(list));
  }
  return files;
};

/** What the site calls itself, from its route table and its `index.html` */
export const siteNames = (tables: readonly RouteTableHead[], html: string): SiteNames => {
  const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
  const site = tables.find((table) => table.site['siteUrl'] !== undefined)?.site ?? tables[0]?.site ?? {};
  const home = tables.flatMap((table) => table.routes).find((route) => route.path === '/')?.meta ?? {};
  const ofHtml = (pattern: RegExp): string | undefined => {
    const found = pattern.exec(html)?.[1];
    return found && decoded(found).trim();
  };
  return {
    origin: (text(site['siteUrl']) ?? '').replace(/\/+$/, ''),
    name:
      text(site['siteName']) ??
      text(site['title']) ??
      text(home['title']) ??
      ofHtml(/<title\b[^>]*>([^<]+)<\/title>/i) ??
      'Home',
    description:
      text(home['description']) ??
      text(site['description']) ??
      ofHtml(/<meta\s[^>]*\bname="description"[^>]*\bcontent="([^"]+)"/i),
  };
};

/** What a page shows, with its links to other texts leading to the Markdown of those; code stays as it is */
const withCopies = (markdown: string, texts: ReadonlySet<string>, origin: string): string =>
  markdown.replace(
    /^ *(`{3,})[^]*?^ *\1|`+[^`]+`+|\]\(([^()\s#]+)(#[^()\s]*)?\)/gm,
    (all, _fence, address?: string, hash = '') => {
      const path = address?.startsWith(`${origin}/`) ? address.slice(origin.length) : undefined;
      return path && texts.has(path) ? `](${origin}${markdownAddress(path)}${hash})` : all;
    },
  );

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
const fieldOf = ({ fields }: ContentArticle, name: string): string | undefined => fields[name] as string | undefined;

/** What the components of a text show, as Markdown, by the text's address: known once `--prerender` has opened its page */
type Shown = ReadonlyMap<string, readonly string[]>;

/** An article as a file of Markdown of its own */
const copyOf = (article: ContentArticle, origin: string, shown: Shown): string => {
  const { path, title, heading } = article;
  const facts = [
    `title: ${JSON.stringify(title)}`,
    ...['description', 'author'].flatMap((name) => {
      const value = fieldOf(article, name);
      return value ? [`${name}: ${JSON.stringify(value)}`] : [];
    }),
    ...['date', 'updated'].flatMap((name) => (fieldOf(article, name) ? [`${name}: ${fieldOf(article, name)}`] : [])),
    ...(origin ? [`url: ${origin}${path}`] : []),
  ];
  const text = articleMarkdown(article, origin, shown.get(path));
  return `---\n${facts.join('\n')}\n---\n\n${heading ? '' : `# ${title}\n\n`}${text}\n`;
};

/** What a page that is no article shows, with its title above it */
const textOfPage = ({ title, text }: OtherPage): string => (/^# /m.test(text!) ? text! : `# ${title}\n\n${text}`);

/** Such a page as a file of Markdown of its own */
const copyOfPage = (page: OtherPage, origin: string): string => {
  const { address, title, description } = page;
  const facts = [
    `title: ${JSON.stringify(title)}`,
    ...(description ? [`description: ${JSON.stringify(description)}`] : []),
    `url: ${origin}${address}`,
  ];
  return `---\n${facts.join('\n')}\n---\n\n${textOfPage(page)}\n`;
};

/** The name of a folder in a list: the title of its own text, or the folder's name as words */
const folderName = (folder: string, byPath: ReadonlyMap<string, ContentArticle>): string => {
  const own = byPath.get(folder)?.title;
  if (own) return own;
  const words = decodeURIComponent(folder.slice(folder.lastIndexOf('/') + 1)).replace(/[-_]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The articles by the folder their file is in, the folders above others first */
const byFolder = (articles: readonly ContentArticle[]): [folder: string, articles: ContentArticle[]][] =>
  [...Map.groupBy(articles, ({ folder }) => folder)]
    .map(([folder, own]): [string, ContentArticle[]] => [
      folder,
      own.sort((a, b) => Number(b.path === folder) - Number(a.path === folder)),
    ])
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));

/** `llms.txt` (llmstxt.org): what the site is, and its pages with a sentence on each, as links to their Markdown */
const llmsText = (articles: readonly ContentArticle[], others: readonly OtherPage[], site: SiteNames): string => {
  const byPath = new Map(articles.map((article) => [article.path, article]));
  const line = (title: string, address: string, description: string | undefined): string =>
    `- [${oneLine(title).replace(/[[\]]/g, '\\$&')}](${site.origin}${address})${description ? `: ${oneLine(description)}` : ''}`;
  const ofArticle = (article: ContentArticle): string =>
    line(article.title, markdownAddress(article.path), fieldOf(article, 'description'));
  const groups = byFolder(articles);
  const pages = [
    ...(groups.find(([folder]) => folder === '/')?.[1].map(ofArticle) ?? []),
    ...others.map(({ title, address, description, text }) =>
      line(title, text === undefined ? address : markdownAddress(address), description),
    ),
  ];
  const sections = [
    ...(pages.length > 0 ? [`## Pages\n\n${pages.join('\n')}`] : []),
    ...groups
      .filter(([folder]) => folder !== '/')
      .map(([folder, own]) => {
        const names = [
          ...foldersOf(folder)
            .filter((above) => above !== '/')
            .reverse(),
          folder,
        ];
        return `## ${names.map((name) => oneLine(folderName(name, byPath))).join(' / ')}\n\n${own.map(ofArticle).join('\n')}`;
      }),
  ];
  const summary = site.description ? [`> ${oneLine(site.description)}`] : [];
  return [`# ${oneLine(site.name)}`, ...summary, ...sections].join('\n\n') + '\n';
};

/** `llms-full.txt`: every article whole, for a reader who wants all of them at once */
const llmsFullText = (
  articles: readonly ContentArticle[],
  others: readonly OtherPage[],
  site: SiteNames,
  shown: Shown,
): string => {
  const ofPages = others.flatMap((page) => {
    if (page.text === undefined) return [];
    const [title, ...rest] = textOfPage(page).split('\n');
    return title!.startsWith('# ')
      ? [`${title}\n\nSource: ${site.origin}${page.address}\n\n${rest.join('\n').trim()}`]
      : [`# ${page.title}\n\nSource: ${site.origin}${page.address}\n\n${page.text}`];
  });
  const texts = byFolder(articles).flatMap(([, own]) =>
    own.map((article) => {
      const text = articleMarkdown(article, site.origin, shown.get(article.path));
      // Its title, and where it is, above the text without its first heading
      const body = article.heading
        ? text.replace(/^#[^\n]*(?:\n=+[ \t]*(?=\n|$))?|^[^\n]*\n=+[ \t]*/, '').trim()
        : text;
      return `# ${article.title}\n\nSource: ${site.origin}${article.path}\n\n${body}`;
    }),
  );
  const summary = site.description ? `> ${oneLine(site.description)}\n\n` : '';
  return `# ${oneLine(site.name)}\n\n${summary}${[...ofPages, ...texts].join('\n\n---\n\n')}\n`;
};

const escaped = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** How many articles a feed holds: a reader asks for it again and again, for what is new */
const FEED_LENGTH = 50;

/** `feed.xml` (RSS): the texts with a `date`, the newest first */
const feedOf = (dated: readonly ContentArticle[], { origin, name, description }: SiteNames): string => {
  const items = [...dated]
    .sort((a, b) => (fieldOf(a, 'date')! < fieldOf(b, 'date')! ? 1 : -1))
    .slice(0, FEED_LENGTH)
    .map((article) => {
      const address = origin + article.path;
      return [
        '    <item>',
        `      <title>${escaped(article.title)}</title>`,
        `      <link>${escaped(address)}</link>`,
        `      <guid>${escaped(address)}</guid>`,
        `      <pubDate>${new Date(fieldOf(article, 'date')!).toUTCString()}</pubDate>`,
        ...(fieldOf(article, 'description')
          ? [`      <description>${escaped(fieldOf(article, 'description')!)}</description>`]
          : []),
        '    </item>',
      ].join('\n');
    });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escaped(name)}</title>`,
    `    <link>${escaped(origin)}/</link>`,
    `    <description>${escaped(description ?? name)}</description>`,
    `    <atom:link href="${escaped(origin)}/${FEED}" rel="self" type="application/rss+xml" />`,
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
};

export const LLMS = 'llms.txt';
export const LLMS_FULL = 'llms-full.txt';
export const FEED = 'feed.xml';

/** The articles that a feed has: dated ones that may be found, on a site that knows its own address */
export const datedArticles = ({ articles }: Content, site: SiteNames): ContentArticle[] =>
  site.origin ? articles.filter((article) => !article.hidden && fieldOf(article, 'date')) : [];

/** What a reader without the app gets */
export const readerFiles = (
  content: Content,
  otherPages: readonly OtherPage[],
  site: SiteNames,
  shownParts: Shown = new Map(),
): SiteFiles => {
  const files: SiteFiles = new Map();
  const open = content.articles.filter(({ hidden }) => !hidden);
  if (open.length === 0) return files;
  const texts = new Set(open.map((article) => article.path));
  const linked = (markdown: string): string => withCopies(markdown, texts, site.origin);
  const others = otherPages.map((page) => (page.text === undefined ? page : { ...page, text: linked(page.text) }));
  const shown = new Map([...shownParts].map(([path, parts]) => [path, parts.map(linked)]));
  for (const article of open) files.set(fileFor(markdownAddress(article.path)), copyOf(article, site.origin, shown));
  files.set(LLMS, llmsText(open, others, site));
  files.set(LLMS_FULL, llmsFullText(open, others, site, shown));
  for (const page of others) {
    if (page.text !== undefined) files.set(fileFor(markdownAddress(page.address)), copyOfPage(page, site.origin));
  }
  const dated = datedArticles(content, site);
  if (dated.length > 0) files.set(FEED, feedOf(dated, site));
  return files;
};
