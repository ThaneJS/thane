import { defineComponent, html, repeat } from 'thane';
import type { Article } from 'thane/content';

/** An article with the list of its headings */
export const ArticleText = defineComponent<{ article: Article }>(
  ({ props }) => html`
    <article>
      <h1>${props.article.title}</h1>
      <ul class="contents">
        ${repeat(props.article.headings, (heading) => html`<li><a href=${`#${heading.id}`}>${heading.text}</a></li>`)}
      </ul>
      <div class="text">${props.article.body}</div>
    </article>
  `,
);
