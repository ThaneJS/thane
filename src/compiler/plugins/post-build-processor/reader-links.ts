/**
 * What the file of a page says to a reader that runs no script: where the site's texts are listed, and, on the page of
 * a text, the text itself.
 */
import { attributeValue } from '../../utils/html-attributes.js';
import type { ContentArticle } from '../../content/content.js';
import { plainHtml } from '../../content/render.js';
import { articleFile, FEED, LLMS } from '../../content/site-files.js';

export interface ReaderLinks {
  /** The text that the page shows */
  article: ContentArticle | undefined;
  base: string;
  hasLlms: boolean;
  hasFeed: boolean;
  /** The page's file has what the app shows on it, the text too */
  prerendered: boolean;
}

const escaped = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const withReaderLinks = (html: string, options: ReaderLinks): string => {
  const { article, base, hasLlms, hasFeed, prerendered } = options;
  const links = [
    // The text is fetched beside the scripts, and not after they have run
    ...(article
      ? [
          `<link rel="preload" as="fetch" crossorigin href="${attributeValue(`${base.replace(/\/$/, '')}/${articleFile(article.path).split('/').map(encodeURIComponent).join('/')}`)}">`,
        ]
      : []),
    ...(hasLlms ? [`<link rel="describedby" type="text/plain" href="/${LLMS}">`] : []),
    ...(hasFeed ? [`<link rel="alternate" type="application/rss+xml" href="/${FEED}">`] : []),
  ].join('');
  if (links) html = html.replace(/<\/head>/i, (close) => links + close);
  if (!article || prerendered) return html;
  const text = `<noscript><main><h1>${escaped(article.title)}</h1>${plainHtml(article.rendered.body)}</main></noscript>`;
  return html.includes('</body>') ? html.replace('</body>', () => text + '</body>') : html + text;
};
