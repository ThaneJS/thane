import { definePage, html, when } from 'thane';
import { loadArticle } from 'thane/content';

export const PostPage = definePage(
  '/blog/:slug',
  loadArticle,
  ({ data }) => html`
    <h1>${data.title}</h1>
    <time>${data.date}</time>
    ${when(data.subtitle, html`<p class="subtitle">${data.subtitle}</p>`)} ${data.body}
  `,
);
