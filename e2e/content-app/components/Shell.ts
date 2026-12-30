import { defineComponent, html } from 'thane';

export const ContentShell = defineComponent(
  () => html`
    <nav>
      <a href="/">Home</a>
      <a href="/docs">Docs</a>
      <a href="/docs/first-steps">First steps</a>
      <a href="/blog">Blog</a>
      <a href="/about">About</a>
      <a href="/tour">Tour</a>
      <a href="/docs/nothing">Nothing</a>
    </nav>
    <router-outlet></router-outlet>
  `,
);
