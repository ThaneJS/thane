import { definePage, html } from 'thane';
import { loadArticle } from 'thane/content';

export const AboutPage = definePage(
  '/about',
  loadArticle,
  ({ data }) => html`
    <h1>${data.title}</h1>
    <p class="category">${data.category}</p>
    ${data.body}
  `,
);
