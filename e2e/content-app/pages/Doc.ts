import { definePage, html } from 'thane';
import { loadArticle } from 'thane/content';
import { ArticleText } from '../components/ArticleText.js';

export const DocPage = definePage('/docs/:slug', loadArticle, ({ data }) => html`${ArticleText({ article: data })}`);
