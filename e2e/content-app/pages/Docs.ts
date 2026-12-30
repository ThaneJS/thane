import { definePage, html, repeat } from 'thane';
import { listArticles, loadArticle } from 'thane/content';

/** The text of a folder, and the list of what is in it */
export const DocsPage = definePage(
  '/docs',
  async (route) => {
    const [article, list] = await Promise.all([loadArticle(route), listArticles('/docs')]);
    return article && { article, list };
  },
  ({ data }) => html`
    <h1>${data.article.title}</h1>
    ${data.article.body}
    <ol class="menu">
      ${repeat(data.list, (entry) => html`<li><a href=${entry.path}>${entry.title}</a></li>`)}
    </ol>
  `,
);
