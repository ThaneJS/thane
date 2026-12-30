import { definePage, html, repeat } from 'thane';
import { listArticles } from 'thane/content';

export const BlogPage = definePage(
  '/blog',
  () => listArticles('/blog'),
  ({ data }) => html`
    <h1>Blog</h1>
    <ul class="posts">
      ${repeat(
        data,
        (post) =>
          html`<li><a href=${post.path}>${post.title}</a> <time>${post.date}</time> ${post.tags.join(', ')}</li>`,
      )}
    </ul>
  `,
);
