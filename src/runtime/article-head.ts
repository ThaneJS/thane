/**
 * The head of an article's page: what its front matter says, in the names a route's `meta` has. The build writes it
 * into the page's file and the router into the page that is open, so both come from here.
 */
import type { RouteMeta } from './router-head.js';

/** An article as the build writes it for the app: every field of its front matter, and what Thane adds */
export interface ArticleRecord {
  path: string;
  title: string;
  /** The address of its Markdown, unless it has none */
  markdown?: string;
  [field: string]: unknown;
}

/**
 * The fields of the route's head that an article fills in: those of its front matter that a head has, and any other for
 * a field of the app's own (`customMeta`). One with a `date` is an article to a search engine too.
 */
export const articleHead = (article: ArticleRecord): RouteMeta & Record<string, unknown> => {
  // Fields of a route's head that a text may well use for something of its own: `type: guide`
  const { type: _type, siteName: _name, locale: _locale, twitter: _twitter, jsonLd: _data, ...fields } = article;
  const { title, description, date, updated, author } = fields;
  if (!date) return fields;
  return {
    ...fields,
    type: 'article',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Article',
      'headline': title,
      description,
      'datePublished': date,
      'dateModified': updated ?? date,
      'author': author && { '@type': 'Person', 'name': author },
    },
  };
};
