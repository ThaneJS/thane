# Getting Started

From an empty folder to an app with state, a list, loaded data and pages. Each part ends with a link to its page on
[thanejs.dev](https://thanejs.dev/docs), which has more, and examples that run.

## Install

You need [Bun](https://bun.sh) 1.5.0, exactly: each version of Thane builds with one version of Bun. Where there is
only Node and npm, `npm install --save-dev bun@1.5.0` puts it in the project.

→ [Installation](https://thanejs.dev/docs/start/installation)

## A New Project

```bash
bunx thane init my-app
cd my-app
bun install
bun run dev
```

Open `http://localhost:4200`. The page has a button that counts its clicks, and follows your edits as you save them,
with its state kept.

`thane init` writes nine files. The app starts in `src/main.ts`, its first component is
`src/app/components/App.ts`, and `AGENTS.md` is the guide that a coding agent reads before it works on the app.

In a project of your own, run `bun add thane`, write an `index.html` and a `src/main.ts`, and extend Thane's
`tsconfig.json`:

```json
{ "extends": "thane/tsconfig.json" }
```

→ [Quick start](https://thanejs.dev/docs/start/quick-start) ·
[Project layout](https://thanejs.dev/docs/start/project-layout)

## A Component

A component is a function that runs once and returns its markup. Its name gives its element: `PriceTag` is
`<price-tag>`.

```typescript
// src/app/components/PriceTag.ts
import { css, defineComponent, html } from 'thane';

export const PriceTag = defineComponent<{ amount: number }>(({ props }) => ({
  template: html`<strong>${props.amount.toFixed(2)}</strong>`,
  styles: css`
    strong {
      color: seagreen;
    }
  `,
}));
```

Another component shows it with a call, `${PriceTag({ amount: 3.5 })}`. Its styles apply to it alone. `mount()` in
`src/main.ts` puts the first component on the page:

```typescript
// src/main.ts
import { mount } from 'thane';
import { App } from './app/components/App.js';

mount(App);
```

→ [Components](https://thanejs.dev/docs/guide/components) · [Props](https://thanejs.dev/docs/guide/props) ·
[Styling](https://thanejs.dev/docs/guide/styling)

## State

A signal holds a value. `cups()` reads it, and `cups(2)` writes it. A `computed()` is worked out from others.

```typescript
// src/app/components/Order.ts
import { computed, defineComponent, html, signal } from 'thane';
import { PriceTag } from './PriceTag.js';

export const Order = defineComponent(() => {
  const cups = signal(1);
  const total = computed(() => cups() * 3.5);

  return html`
    <button @click=${cups(cups() + 1)}>Another cup</button>
    <p>${cups()} cups: ${PriceTag({ amount: total() })}</p>
  `;
});
```

A click writes `cups`, and the two places that follow it are updated. Nothing else runs. With
`const total = cups() * 3.5`, the total would be worked out once and stay: that is a build error, and the message is
the line to write.

→ [Signals](https://thanejs.dev/docs/guide/signals) · [Computed values](https://thanejs.dev/docs/guide/computed) ·
[Events](https://thanejs.dev/docs/guide/events)

## A List

`repeat()` shows an array. Give it the property that tells its items apart, and each row stays with its item.
`bind:value` ties a field to a signal.

```typescript
// src/app/components/Tasks.ts
import { defineComponent, html, repeat, signal } from 'thane';

export const Tasks = defineComponent(() => {
  const tasks = signal<{ id: number; title: string }[]>([]);
  const title = signal('');
  const add = () => {
    tasks([...tasks(), { id: Date.now(), title: title() }]);
    title('');
  };

  return html`
    <form @submit.prevent=${add}>
      <input bind:value=${title} aria-label="New task" />
      <button disabled=${title() === ''}>Add</button>
    </form>
    <ul>
      ${repeat(tasks(), (task) => html`<li>${task.title}</li>`, { key: 'id' })}
    </ul>
  `;
});
```

→ [Lists](https://thanejs.dev/docs/guide/lists) · [Forms](https://thanejs.dev/docs/guide/forms)

## A Condition

`when()` shows a template while its condition is true, and another one, if you give it, while it is not:

```typescript
html`${when(tasks().length > 0, html`<p>${tasks().length} to do</p>`, html`<p>All done</p>`)}`;
```

→ [Conditionals](https://thanejs.dev/docs/guide/conditionals)

## Loading Data

An `async` computed loads its value, and loads again when a signal that it read changes. `when()` shows how far it
is:

```typescript
// src/app/pages/People.ts
import { computed, defineComponent, html, repeat, signal, when } from 'thane';

type Person = { id: string; name: string };

export const People = defineComponent(() => {
  const query = signal('');
  const people = computed(async (abort) => {
    const response = await fetch(`/api/people?q=${encodeURIComponent(query())}`, { signal: abort });
    if (!response.ok) throw new Error(`The server answered ${response.status}`);
    return (await response.json()) as Person[];
  });

  return html`
    <input bind:value=${query} aria-label="Search" />
    ${when(
      people,
      (found) => html`
        <ul>
          ${repeat(found, (person) => html`<li><a href="/people/${person.id}">${person.name}</a></li>`, { key: 'id' })}
        </ul>
      `,
      { loading: html`<p>Loading</p>`, failed: html`<p>${people.error()?.message}</p>` },
    )}
  `;
});
```

Each keystroke cancels the request before it, and the newest answer wins. A change that is saved is an `action()`.

→ [Loading data](https://thanejs.dev/docs/guide/loading-data) ·
[Saving data](https://thanejs.dev/docs/guide/saving-data)

## Pages

A route table gives each page its address. A page can load its data before it shows, and links are plain `<a href>`:

```typescript
// src/app/routes.ts
import { defineRoutes } from 'thane/router';

export default defineRoutes({
  '/': { component: () => import('./pages/People.js').then((m) => m.People) },
  '/people/:id': { component: () => import('./pages/Person.js').then((m) => m.PersonPage) },
  notFound: { component: () => import('./pages/Missing.js').then((m) => m.MissingPage) },
});
```

```typescript
// src/app/pages/Person.ts
import { definePage, html } from 'thane';

export const PersonPage = definePage(
  '/people/:id',
  async ({ params }, abort) => {
    const response = await fetch(`/api/people/${params.id}`, { signal: abort });
    if (response.status === 404) return null; // the notFound page
    if (!response.ok) throw new Error(`The server answered ${response.status}`);
    return (await response.json()) as { name: string };
  },
  ({ data }) => html`<h1>${data.name}</h1><a href="/">Everyone</a>`,
);
```

`mount(routes)` in `src/main.ts` starts the app. With a frame around the pages, a component that has a
`<router-outlet>` in its template, it is `mount(Shell, { routes })`.

→ [Routing](https://thanejs.dev/docs/guide/routing)

## Texts

Documentation, a blog or an about page is Markdown in `content/`, beside `src/`. The file's place is its address:
`content/docs/first-steps.md` is `/docs/first-steps`. One page shows all of a folder's texts, as the route `/docs/*` is
`/docs` and every address below it:

```typescript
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

The build checks the links in a text and the components it uses, colours its code, and writes it for search engines and
agents as well: in the page's HTML, as Markdown at `/docs/first-steps.md`, and in `llms.txt`.

→ [Texts in Markdown](markdown.md)

## Check

```bash
bun run check
```

It reports type errors, mistakes in state and templates, and links that no route answers, each with the line to
write. `Check passed.` is the end of a run that found none. `thane dev` and `thane build` make the same checks, and
an error stops the build.

A tool that has code as text, the examples of a guide or what a coding agent has just written, checks it without a project:

```js
import { checkFiles } from 'thane/check';

const found = await checkFiles({ 'src/main.ts': code });
for (const { file, line, code, message, fix } of found) console.log(file, line, code, message, fix);
```

It gives what `thane check --json` prints, and an empty list for code that is right. With
`{ entries: ['src/first.ts', 'src/second.ts'] }` each entry is an app of its own, which checks hundreds of examples in a
second or two. It runs in Bun, inside a project that has Thane, and runs none of the code it is given.

→ [Every error, with its fix](https://thanejs.dev/errors), also in this repository: [Lint Rules](lint-rules.md)

## Build

```bash
bun run build
```

`dist/` is then the whole app, as files for any static host. Have the host answer an address that is no file with
`index.html`. `bun run serve` shows the same build on your machine, and `thane build --prod --prerender` also writes
the content of each page into its file. `document.prerendering` is `true` while the build has a page open, as in a browser
that loads a page ahead of a visit: `when(!document.prerendering, …)` keeps a video or a map out of the file.

A route with parameters (`/people/:id`) has as many pages as its data. Which ones the build writes, and files that code
makes, are in `src/build.ts`. (The pages of [texts](#texts) need nothing there, and
[texts that code makes](markdown.md#texts-that-code-makes) are its `texts`.)

```ts
import { defineBuild } from 'thane/build';

const response = await fetch('https://api.example.com/people');
const people = (await response.json()) as { id: number; name: string }[];

export default defineBuild({
  pages: { '/people/:id': people.map(({ id }) => ({ id })) },
  files: Object.fromEntries(people.map((one) => [`/people/${one.id}.json`, JSON.stringify(one)])),
});
```

The build runs it in Bun, on your machine: it can ask a server, read files with `filesIn('data/*.json')` and `await`, and
nothing of it goes into the app. The page loads `/people/1.json` like any other data. `thane dev` writes the
files too, and again when `src/build.ts` or a file it read changes; the pages are written by `--prod`. `thane check`
checks its types, and runs it only when it gives `texts`. With a `siteUrl` in the route table's `meta`, the build lists its pages in
`sitemap.xml`. For Bun's own functions, install `@types/bun` and put
`/// <reference types="bun" />` on its first line.

→ [Building](https://thanejs.dev/docs/guide/building) ·
[Deploy to a static host](https://thanejs.dev/docs/recipes/deploy-to-a-static-host) ·
[Prerendering](https://thanejs.dev/docs/guide/prerendering)

## Next

- [The tutorial](https://thanejs.dev/learn), written in the browser, one step at a time
- [The tour](https://thanejs.dev/docs/start/tour), each part of Thane in ten minutes
- [The playground](https://thanejs.dev/playground), with nothing to install

← [Back to Docs](README.md)
