/**
 * `sitemap.xml`, the list of a site's pages for search engines. A production build writes it for an app whose route
 * table has a `siteUrl`, from the pages it has written: their addresses are in no other place, and a list that is
 * kept by hand forgets one.
 */
import { resolveHead, type HeadTag } from '../../../runtime/router-head.js';

export const SITEMAP = 'sitemap.xml';

/** Where a crawler looks first, and learns of the sitemap */
export const ROBOTS = 'robots.txt';
export const robotsOf = (origin: string): string => `User-agent: *\nAllow: /\n\nSitemap: ${origin}/${SITEMAP}\n`;

/** How many pages a search engine reads in one sitemap (sitemaps.org) */
export const MOST_PAGES = 50_000;

const canonicalOf = (tags: readonly HeadTag[]): string | undefined => {
  for (const tag of tags) if ('link' in tag && tag.link['rel'] === 'canonical') return tag.link['href'];
  return undefined;
};

/** The address of a page of the site as its head names it where the page says nothing of its own; none without a `siteUrl` */
export const ownAddress = (site: Record<string, unknown>, address: string): string | undefined => {
  const { siteUrl, trailingSlash } = site;
  if (typeof siteUrl !== 'string') return undefined;
  return canonicalOf(resolveHead({ siteUrl, trailingSlash: trailingSlash === true }, {}, address, undefined).tags);
};

/** An address in one spelling: `/über` and `/%C3%BCber` are the same page */
const spelled = (address: string): string => (URL.canParse(address) ? new URL(address).href : address);

/**
 * The address a page is listed under, or null for one that is not to be found: it says `noindex`, has no canonical
 * address, or names another page's as the one to list. `own` is the page's (see ownAddress).
 */
export const listedAddress = (tags: readonly HeadTag[], own: string): string | null => {
  const hidden = tags.some(
    (tag) =>
      'meta' in tag && tag.meta['name'] === 'robots' && /\b(noindex|none)\b/i.test(String(tag.meta['content'] ?? '')),
  );
  const canonical = canonicalOf(tags);
  if (hidden || canonical === undefined) return null;
  const address = spelled(canonical);
  return spelled(own) === address ? address : null;
};

const escaped = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/** The sitemap of these addresses, each with the day its page was last changed, where that is known */
export const sitemapOf = (addresses: ReadonlyMap<string, string | undefined>): string =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...[...addresses].map(
      ([address, changed]) =>
        `  <url><loc>${escaped(address)}</loc>${changed ? `<lastmod>${escaped(changed)}</lastmod>` : ''}</url>`,
    ),
    '</urlset>',
    '',
  ].join('\n');
