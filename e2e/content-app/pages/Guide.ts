import { action, definePage, html, signal, when } from 'thane';
import { loadArticle, type Article } from 'thane/content';
import { ArticleText } from '../components/ArticleText.js';

/** Its text, and below it another one in a component, which a click changes */
export const GuidePage = definePage('/docs/guide/:slug', loadArticle, ({ data }) => {
  const other = signal<Article>(data);
  const next = action(async () => {
    other((await loadArticle({ pattern: '/docs/:slug', path: '/docs/first-steps' })) ?? data);
  });
  return html`
    <h1>${data.title}</h1>
    <div class="own">${data.body}</div>
    <button class="next" @click=${() => next()}>Next</button>
    ${when(next.error(), html`<p class="failed">Not loaded</p>`)} ${ArticleText({ article: other() })}
    <div class="direct">${other().body}</div>
  `;
});
