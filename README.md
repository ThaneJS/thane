<div align="center">

<img src="https://raw.githubusercontent.com/thanejs/thane/HEAD/docs/assets/thane-logo.svg" alt="Thane logo" width="120" />

# Thane

### Level with hand-written JavaScript. And if it builds, it updates.

**A TypeScript UI framework whose compiler does the work · No virtual DOM · About 1 KB for a counter**

[![package version](https://img.shields.io/npm/v/thane?style=flat-square&color=cb3837&label=package)](https://www.npmjs.com/package/thane)
[![license](https://img.shields.io/github/license/thanejs/thane?style=flat-square&color=blue)](https://github.com/thanejs/thane/blob/master/LICENSE)
[![bundle size](https://img.shields.io/badge/counter_app-~1KB_gzip-brightgreen?style=flat-square)](https://github.com/thanejs/thane)
[![TypeScript](https://img.shields.io/badge/TypeScript-first-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![CI](https://img.shields.io/github/actions/workflow/status/thanejs/thane/ci.yml?branch=master&style=flat-square&label=tests)](https://github.com/thanejs/thane/actions)
[![js-framework-benchmark](https://img.shields.io/badge/js--framework--benchmark-4th_of_213-brightgreen?style=flat-square)](https://krausest.github.io/js-framework-benchmark/2026/chrome158.html)

**[Website](https://thanejs.dev)** · **[Docs](https://thanejs.dev/docs)** · **[Tutorial](https://thanejs.dev/learn)** · **[Playground](https://thanejs.dev/playground)** · **[Benchmarks](https://thanejs.dev/benchmarks)**

</div>

## 🏁 The fastest framework in the public benchmark

**First of the 127 entries without a note, and 4th of all 213**, in the
[official results of js-framework-benchmark for Chrome 158](https://krausest.github.io/js-framework-benchmark/2026/chrome158.html):

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/thanejs/thane/HEAD/docs/assets/benchmark-dark.svg" />
  <img src="https://raw.githubusercontent.com/thanejs/thane/HEAD/docs/assets/benchmark-light.svg" alt="Duration relative to the fastest in js-framework-benchmark, Chrome 158: Vanilla JS 1.03, Thane 0.2.0 1.03, Vue Vapor 1.11, Solid 1.13, Svelte 1.18, Vue 1.28, Preact 1.30, Angular 1.50, React 1.55" width="600" />
</picture>

</div>

A note marks, for example, an app that changes the DOM by hand, which is a framework's work. The three entries ahead of
Thane have one, and two of them are plain JavaScript.

The same app is a download of **3.9 KB** in Thane and 51.4 KB in React, compressed. The entry measured is Thane 0.2.0,
and 0.7 is level with it in speed.

**→ [Every operation, and how it is measured](https://thanejs.dev/benchmarks/js-framework-benchmark)** · [the latest results](https://krausest.github.io/js-framework-benchmark/current.html)

<br />

## ✅ If it builds, it updates

A live search, start to finish: each keystroke cancels the request before it, and the newest answer wins. It also has
two bugs of the kind that reaches users. **Thane refuses to build either one:**

<!-- fails: THANE420 -->
```typescript
import { computed, defineComponent, html, repeat, signal, when } from 'thane';
import { api } from '../services/Api.js';

export const Search = defineComponent(() => {
  const query = signal('');
  const products = computed(async (abort) => api.search(query(), abort));

  return html`
    <input bind:value=${query} placeholder="Search products" />
    ${when(products, (found) => html`
      <ul>${repeat(found, (item) => html`
        <li><a href="/product/${item.id}">${item.name}</a></li>
      `, { key: 'id' })}</ul>
    `, { loading: html`<p>Searching…</p>` })}
  `;
});
```

```text
src/components/Search.ts:6:9 - error THANE420: `products` is shown in a template, and nothing shows that it failed: no `failed` template, and no read of `products.error()`.
  fix: Give its `when()` one, `when(products, ready, { loading, failed })`, or show `products.error()`.
src/components/Search.ts:12:22 - error THANE437: No route of the app has the path `/product/…`.
  fix: Correct the path, or add its route: a link that something else than the app answers has `rel="external"`.
```

One command, `thane check`, reads your state, your async code, your links and your types, and gives you or your coding
agent the line to write instead.

**→ [Every error, with its fix](https://thanejs.dev/errors)** · [the 34 rules behind them](https://thanejs.dev/docs/reference/reactivity-rules) · [what the build does not catch](https://thanejs.dev/docs/concepts/known-limitations#not-reported)

<br />

## 🚀 Quick Start

```bash
bunx thane init my-app
cd my-app && bun install && bun run dev
```

A component is a function that runs once. A signal is its state, and the page follows it:

```typescript
import { defineComponent, signal, mount, html } from 'thane';

export const MyCounter = defineComponent(() => {
  const count = signal(0);
  return html`<button @click=${count(count() + 1)}>Count: ${count()}</button>`;
});

mount(MyCounter);
```

- **Bun.** Thane builds with [Bun](https://bun.sh) 1.5.0. Where there is only Node and npm, `npm install thane` and
  `npm install --save-dev bun@1.5.0` put both in the project, and its npm scripts run `thane`.
- **Coding agents.** `thane init` puts `AGENTS.md` at the root of the project: every form the compiler accepts and the
  errors with their fixes, in 3,000 words. `npx skills add thanejs/thane` gives an agent the same guide in a folder
  that has no Thane in it yet. [More for agents](https://thanejs.dev/agents)

**→ [Getting Started](docs/getting-started.md)**, in this repository · [Quick start on the site](https://thanejs.dev/docs/start/quick-start) · [the tutorial](https://thanejs.dev/learn)

<br />

## ⚙️ What the compiler does

<table>
<tr>
<td width="50%">

#### 💻 What you write

```typescript
export const Counter = defineComponent(() => {
  const count = signal(0);
  return html`
    <button @click=${count(count() + 1)}>
      Clicks: ${count()}
    </button>
  `;
});
```

</td>
<td width="50%">

#### ⚙️ What the compiler generates

```javascript
// Static template (parsed once, cloned per instance), first value included
const __tpl = __T(`<button>Clicks: <!---->0<!----></button>`);

// _ns: the clone's elements, in document order
__b: (_ctx, _ns, _subs) => {
  // A compile-time path to the text node, no search
  const _b0 = _ns[0].lastChild.previousSibling;

  // Direct DOM binding: subscribe, skipping the first call
  _subs.push(count.subscribe(v => { _b0.data = v ?? ''; }, true));
  _ns[0].addEventListener('click', () => { count(count() + 1); });
}
```

</td>
</tr>
</table>

> **No virtual DOM.** No runtime template compiler. No tree to diff: only a keyed list compares anything, its keys.<br/>
> The compiler traces every binding at build time and generates the exact DOM operations needed, and nothing more.

**→ [How the compiler works](https://thanejs.dev/docs/concepts/how-the-compiler-works)** · [what ends up in the file](https://thanejs.dev/docs/concepts/what-ships)

<br />

## 🧬 Features

<table>
<tr>
<td width="33%" valign="top">

### 🔬 Compile-Time Optimized
HTML templates become static `<template>` elements with direct DOM path navigation. The browser parses each once, and Thane parses nothing at runtime.

</td>
<td width="33%" valign="top">

### ⚡ Fine-Grained Reactivity
Signal subscriptions at individual binding level. Only the exact text node, attribute, or style that changed gets updated.
Data that is loaded is a signal too: `computed(async …)` drops an answer that arrives late and has `loading()` and
`error()`, and `action()` saves a change.

</td>
<td width="33%" valign="top">

### 🪶 A Small Runtime
Most logic runs at compile time, and an app bundles only the runtime it uses: a counter is about 1 KB gzipped, an app
with a keyed list, a computed and a conditional under 4 KB.

</td>
</tr>
<tr>
<td width="33%" valign="top">

### 🌐 Light DOM
No Shadow DOM. Components render as regular DOM elements, and each component's CSS is scoped to it by its class.

</td>
<td width="33%" valign="top">

### 📦 Built-in Directives
`when()` with an else branch, a narrowing form and the three states of data that loads, and `repeat()` with keyed
reconciliation and an empty state, nested at any depth. One conditional and one list: anything else is a build error
that prints the line to write.

</td>
<td width="33%" valign="top">

### 🛡️ TypeScript-First
Plain `.ts` files: no new language and no JSX. Templates, handlers and refs are typed, and so is
routing, and a type error stops the build.

</td>
</tr>
</table>

Texts are Markdown in `content/`, with the app's components in them. The build checks their links and props like code, and
writes them for crawlers and agents too: in the page's HTML, as Markdown at `/docs/first-steps.md`, and in `llms.txt`
([Texts in Markdown](docs/markdown.md)).

For a site, `thane build --prod --prerender` writes each page with the content the app shows on it, and the app takes it
over when its script has arrived ([Prerendering](https://thanejs.dev/docs/guide/prerendering)).

**→ [All of the docs](https://thanejs.dev/docs)** · [Thane beside React, Vue, Svelte, Solid and Angular](https://thanejs.dev/compare) · [what Thane does not do](https://thanejs.dev/docs/concepts/known-limitations)

<br />

## 🌍 Browser Support

| Chrome | Firefox | Safari | Edge |
|:------:|:-------:|:------:|:----:|
| 120+   | 117+    | 17.2+  | 120+ |

**→ [What sets these versions](https://thanejs.dev/docs/reference/browser-support)**

<br />

## 📖 Learn More

| | |
|:--|:--|
| [Tutorial](https://thanejs.dev/learn) | Write your first components in the browser, one step at a time |
| [Docs](https://thanejs.dev/docs) | Guides, recipes, and a page for each export, with examples that run |
| [Examples](https://thanejs.dev/examples) | Three whole apps to read, run and change |
| [In this repository](docs/README.md) | A start, the lint rules, the reactivity rules and the benchmarks |
| [Contributing](docs/contributing/README.md) | Set up the repository, run the tests, and how the compiler and the runtime are laid out |
| [License](LICENSE) | MIT © Tim Louw |

<br />

<div align="center">

**Built with ❤️ and compiled at light speed.**

</div>
