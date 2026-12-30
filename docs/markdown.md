# Texts in Markdown

An app's texts (documentation, a blog, an about page, terms) are Markdown files in its `content/` folder. Thane turns them
into pages, checks them like code, and gives a crawler or an agent the same texts without running the app. There is
nothing to install or to configure.

## Three Steps

1. **Write the text.** Its place in `content/`, the folder beside `src/`, is its address:

   ```markdown
   ---
   title: First steps
   description: From an empty folder to a running app
   ---

   Run `bunx thane init my-app`, then read about [signals](signals.md).
   ```

   That is `content/docs/first-steps.md`, and so `/docs/first-steps`.

2. **Give it a page.** `loadArticle` is the page's load, and `data.body` is the text:

   ```ts
   // src/app/pages/Doc.ts
   import { definePage, html } from 'thane';
   import { loadArticle } from 'thane/content';

   export const DocPage = definePage(
     '/docs/*',
     loadArticle,
     ({ data }) => html`
       <h1>${data.title}</h1>
       ${data.body}
     `,
   );
   ```

3. **Give the page its route** in the route table, as for any page. `/docs/*` is `/docs` and every address below it, so
   one route shows every text of the folder and of its folders. An address that no text has shows the `notFound` route:

   ```ts
   // src/app/routes.ts
   import { defineRoutes } from 'thane/router';
   import { NotFound } from './pages/NotFound.js';

   export default defineRoutes(
     {
       '/docs/*': { component: () => import('./pages/Doc.js').then((m) => m.DocPage) },
       notFound: { component: NotFound },
     },
     { meta: { siteUrl: 'https://example.com' } },
   );
   ```

`thane dev` shows a changed text at once. A production build writes a page for each text, so `src/build.ts` need not name
them.

| File                            | Address               |
| ------------------------------- | --------------------- |
| `content/index.md`              | `/`                   |
| `content/about.md`              | `/about`              |
| `content/docs/index.md`         | `/docs`               |
| `content/docs/first-steps.md`   | `/docs/first-steps`   |
| `content/docs/guide/signals.md` | `/docs/guide/signals` |

A route that says more goes first: with `/docs` or `/docs/:slug` in the table too, those pages show what is theirs, and
`/docs/*` the rest. A site whose pages are mostly texts has one route for all of them, `/*`: its page shows every text, and
the routes beside it, `/playground`, what is theirs.

## Fields

The fields between the two lines `---` are YAML. Thane knows these, and each is optional but the title, which can also be
the text's first heading:

| Field         | What it does |
| ------------- | ------------ |
| `title`       | The page's title, and its name in every list |
| `description` | For search engines, link previews, `llms.txt` and the feed |
| `date`        | The day it was published, `2026-12-30`. A text with one is in the feed, and is an article to a search engine |
| `updated`     | The day it was last changed, for the sitemap and search engines |
| `author`      | A name |
| `image`       | The image of its link previews: a file beside the text, `./cover.png`, or an address |
| `order`       | Its place in a list: 1 comes first, and a text without one after those that have one |
| `draft`       | `true`: `thane dev` shows it, and a production build leaves it out |
| `robots`      | `noindex` keeps it out of search engines, and out of every list below |
| `canonical`   | The address of the original, when the text was published elsewhere first |

Any other field is yours, and `data` has it: `data.category`. The types come from the texts themselves: a field that every
text of a route has is there, and one that some of them lack may be `undefined`, which a template has to take into account.
A field that the route table's `customMeta` names becomes a tag of the page's head.

## What a Text Can Hold

GitHub's Markdown: tables, task lists, struck text and bare addresses too. And:

- **Links to other texts** name the file, `[Signals](signals.md)` or `[Effects](../guide/signals.md#effects)`, so they work in
  an editor and on GitHub as well. The build writes the address. A link to a page or a file of the site is its address:
  `[Playground](/playground)`, `[As data](/errors.json)`.
- **Images** stand beside the text, `![A chart](./chart.png)`, or in `public/`. The page knows their size before they have
  loaded, so nothing moves.
- **Code** is coloured by the build, with no script in the page. A title and lines to point at go after the language:
  ```` ```ts title="src/main.ts" {2,4-6} ````.
- **Notes**: a quote that starts with `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]`.
- **Headings** have ids, `#first-steps`. One that has to stay when the words change is written `## First steps {#start}`.
- **Comments**, `<!-- like this -->`, are for the authors: no reader gets them.
- **HTML**, but for scripts.

### Components

A component of the app stands in a text by its name:

```markdown
Sales have doubled since March:

<SalesChart year={2026} title="Sales" />

<Hint kind="warning">

Prices are **without** tax.

</Hint>
```

A prop in quotes is a text, one in braces is JSON, and one without a value is `true`. What stands between two tags is
Markdown too, and the component gets it as `props.children`:

```ts
import { defineComponent, html, type Fragment } from 'thane';

export const Hint = defineComponent<{ kind: string; children: Fragment }>(
  ({ props }) => html`<aside class=${props.kind}>${props.children}</aside>`,
);
```

There is nothing to register: any exported component can be used. The type check reads its props in the text as it does in
code. Its script is loaded with a page whose text has it, and with no other page.

## Lists

`listArticles('/docs')` gives the texts of a folder, those of its folders too, without their bodies: for a menu, or for the
front page of a blog. They come in their `order`, then the newest `date` first, then by address.

```ts
import { definePage, html, repeat } from 'thane';
import { listArticles } from 'thane/content';

export const BlogPage = definePage(
  '/blog',
  () => listArticles('/blog'),
  ({ data }) => html`
    <h1>Blog</h1>
    <ul>
      ${repeat(data, (post) => html`<li><a href=${post.path}>${post.title}</a> <time>${post.date}</time></li>`)}
    </ul>
  `,
);
```

Every article has its `headings` (`id`, `text`, `level`), for a list of its contents. A component takes a whole one as a
prop, `ArticleText({ article: data })`, of the type `Article`.

## Texts That Code Makes

A page for each release, for each entry of a list, or from another site is a text like any other: `src/build.ts` gives it, by
the place its file would have in `content/`.

```ts
// src/build.ts
import { defineBuild, filesIn } from 'thane/build';

const releases = JSON.parse(filesIn('releases.json')[0]!.text) as { version: string; notes: string }[];

export default defineBuild({
  texts: Object.fromEntries(
    releases.map(({ version, notes }) => [`docs/releases/${version}.md`, `---\ntitle: Version ${version}\n---\n\n${notes}\n`]),
  ),
});
```

`docs/releases/2.0.md` is `/docs/releases/2.0`, is checked, listed and copied like the texts beside it, and other texts link to
it by its file. A text with the name of a file that is there takes its place, so a build can also add to what is written:
read the file with `filesIn('content/docs/*.md')`, and give it back changed. `thane dev` follows a change to the file it was made
from.

## What the Build Checks

A text fails the build, with its file and line, when it says something that is not so: a link to a text, a heading, a file or
an image that is not there, a component or a prop that does not exist, a text that no route shows, a date that is no date, a
misspelled field, a block of code that never ends. The entries are [THANE440](lint-rules.md#thane440) to
[THANE444](lint-rules.md#thane444). `thane check` finds all of them without building.

## Crawlers and Agents

A search engine, a feed reader or an agent often runs no script. For them a production build writes:

| File                   | What it is |
| ---------------------- | ---------- |
| Each page's HTML       | The page's head, and its text: in a `<noscript>`, or as the app shows it with `--prerender` |
| `/docs/first-steps.md` | The text as Markdown, at the page's address with `.md`, with whole addresses in its links. The page's head names it |
| `/llms.txt`            | The site's texts by folder, each with its description and a link to its Markdown ([llmstxt.org](https://llmstxt.org/)) |
| `/llms-full.txt`       | All of them in one file |
| `/feed.xml`            | RSS, of the texts with a `date` |
| `/sitemap.xml`         | Every page, with the day it was changed |
| `/robots.txt`          | Where the sitemap is |

The last three need the site's address, `siteUrl`, in the route table's `meta`; with it, the addresses in the others are
whole as well.

With `--prerender` the build has seen each page, and the Markdown says what its components show: a chart that has a table
is that table there, and tabs are each of their panels (`role="tabpanel"`) under its name. Without it, a component stands
there as it is written, `<SalesChart year={2026} />`. Pages made of components alone are written as Markdown then too,
without the navigation and the buttons.

A file of your own with one of these names, in `public/` or from `src/build.ts`, takes the place of Thane's. A page that not
every visitor may enter (`canEnter`), or that says `noindex`, is in none of them. **Its text is still a file of the site that
anyone can load**, as everything in `dist/` is: a secret belongs behind a server.

`thane dev` and `thane serve` also answer a request for Markdown (`Accept: text/markdown`) at the page's own address. A static
host does not by itself. In a server or a function of your own it is a few lines:

```js
if (request.headers.get('Accept')?.includes('text/markdown')) {
  const copy = Bun.file(`dist${pathname === '/' ? '/index' : pathname}.md`);
  if (await copy.exists()) return new Response(copy, { headers: { Vary: 'Accept' } });
}
```

## Styles

Code and notes have quiet default colours, for light and dark pages by the page's `color-scheme`. Any rule of yours wins over
them: `.callout`, `.callout-tip`, `.callout-title`; `figure.code`, `figcaption`, `pre mark`; and in code `.code-k` (keyword), `.code-s`
(string), `.code-c` (comment), `.code-n` (number), `.code-f` (function), `.code-t` (type), `.code-g` (tag), `.code-a`
(attribute), `.code-i` and `.code-d` (a line added or removed in a `diff`).

## What Is Not There

- A text runs no code: no expression in braces but JSON, no import. A component does that.
- No footnotes, no search, and no translations.
- A text belongs to the build. One that a visitor writes, a comment or a post in a forum, is data of your server.
